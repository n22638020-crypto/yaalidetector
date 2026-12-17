from __future__ import annotations

import json
import logging
import re
import ssl
import time
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Sequence, Tuple

logger = logging.getLogger("yali.gemini")


class GeminiClientError(RuntimeError):
    def __init__(self, message: str, status_code: int = 502, retryable: bool = False):
        super().__init__(message)
        self.status_code = status_code
        self.retryable = retryable


@dataclass
class GroundingWebSource:
    title: str
    url: str


@dataclass
class GeminiResponse:
    text: str
    grounding_sources: List[GroundingWebSource] = field(default_factory=list)
    search_queries: List[str] = field(default_factory=list)
    model_used: str = ""


def _parse_gemini_error(err_body: str, http_code: int) -> Tuple[str, Optional[float]]:
    clean_msg = ""
    retry_seconds: Optional[float] = None

    try:
        parsed = json.loads(err_body)
        err_obj = parsed.get("error") if isinstance(parsed, dict) else None
        if isinstance(err_obj, dict):
            clean_msg = str(err_obj.get("message") or "").strip()
            for detail in err_obj.get("details") or []:
                if isinstance(detail, dict) and detail.get("retryDelay"):
                    match = re.search(r"([0-9]+(?:\.[0-9]+)?)", str(detail["retryDelay"]))
                    if match:
                        retry_seconds = float(match.group(1))
    except Exception:
        clean_msg = ""

    if not clean_msg:
        clean_msg = re.sub(r"\s+", " ", err_body).strip()[:180]

    if http_code == 429:
        return (
            clean_msg or "Gemini API rate limit reached (HTTP 429). Please wait briefly and try again.",
            retry_seconds,
        )
    return (clean_msg or f"Gemini API returned HTTP {http_code}.", retry_seconds)


class GeminiRestClient:
    """Resilient Gemini REST client with automatic model fallback on 429 rate limits."""

    BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models"

    def __init__(
        self,
        api_key: str,
        model: str = "gemini-4-hydrogen",
        timeout_seconds: float = 30.0,
        fallback_models: Sequence[str] = ("gemini-3-flash-preview", "gemini-3.5-flash-lite"),
    ):
        self.api_key = api_key.strip()
        self.model = model.strip() or "gemini-4-hydrogen"
        self.timeout_seconds = timeout_seconds
        self.fallback_models = tuple(m.strip() for m in fallback_models if m and m.strip())
        self._ssl_ctx = ssl.create_default_context()

    def _candidate_models(self, preferred_model: Optional[str]) -> List[str]:
        ordered: List[str] = []
        for candidate in [preferred_model or self.model, self.model, *self.fallback_models]:
            if candidate and candidate not in ordered:
                ordered.append(candidate)
        return ordered

    def _invoke_model(
        self,
        *,
        model_name: str,
        system_instruction: str,
        parts: List[Dict[str, Any]],
        enable_search: bool,
        enable_url_context: bool,
        expect_json: bool,
        temperature: float,
    ) -> GeminiResponse:
        body: Dict[str, Any] = {
            "systemInstruction": {"parts": [{"text": system_instruction}]},
            "contents": [{"role": "user", "parts": parts}],
            "generationConfig": {
                "temperature": temperature,
            },
        }

        tools: List[Dict[str, Any]] = []
        if enable_search:
            tools.append({"google_search": {}})
        if enable_url_context:
            tools.append({"url_context": {}})

        if tools:
            body["tools"] = tools
        elif expect_json:
            body["generationConfig"]["responseMimeType"] = "application/json"

        endpoint = f"{self.BASE_URL}/{model_name}:generateContent"
        encoded = json.dumps(body).encode("utf-8")
        req = urllib.request.Request(
            endpoint,
            data=encoded,
            method="POST",
            headers={
                "Content-Type": "application/json",
                "x-goog-api-key": self.api_key,
                "User-Agent": "yali-detector-orchestrator/1.0",
            },
        )

        with urllib.request.urlopen(req, timeout=self.timeout_seconds, context=self._ssl_ctx) as resp:
            raw = resp.read().decode("utf-8")

        payload = json.loads(raw)
        candidates = payload.get("candidates") or []
        if not candidates:
            prompt_feedback = payload.get("promptFeedback") or {}
            raise GeminiClientError(
                f"Gemini returned no candidates ({prompt_feedback.get('blockReason', 'empty response')}).",
                status_code=502,
                retryable=False,
            )

        first = candidates[0]
        content_parts = (first.get("content") or {}).get("parts") or []
        text_segments = [p.get("text", "") for p in content_parts if isinstance(p, dict) and p.get("text")]
        combined_text = "\n".join(text_segments).strip()

        grounding = first.get("groundingMetadata") or {}
        chunks = grounding.get("groundingChunks") or []
        sources: List[GroundingWebSource] = []
        seen_urls = set()
        for chunk in chunks:
            web = chunk.get("web") if isinstance(chunk, dict) else None
            if isinstance(web, dict):
                uri = str(web.get("uri") or "").strip()
                title = str(web.get("title") or uri).strip()
                if uri and uri not in seen_urls:
                    seen_urls.add(uri)
                    sources.append(GroundingWebSource(title=title, url=uri))

        queries = [str(q) for q in (grounding.get("webSearchQueries") or []) if q]
        return GeminiResponse(
            text=combined_text,
            grounding_sources=sources,
            search_queries=queries,
            model_used=model_name,
        )

    def generate(
        self,
        *,
        system_instruction: str,
        parts: List[Dict[str, Any]],
        enable_search: bool = False,
        enable_url_context: bool = False,
        expect_json: bool = True,
        temperature: float = 0.2,
        model_override: Optional[str] = None,
    ) -> GeminiResponse:
        if not self.api_key:
            raise GeminiClientError(
                "GEMINI_API_KEY is not configured on the AI orchestrator.",
                status_code=503,
                retryable=False,
            )

        candidates = self._candidate_models(model_override)
        last_error: Optional[GeminiClientError] = None

        for idx, model_name in enumerate(candidates):
            try:
                return self._invoke_model(
                    model_name=model_name,
                    system_instruction=system_instruction,
                    parts=parts,
                    enable_search=enable_search,
                    enable_url_context=enable_url_context,
                    expect_json=expect_json,
                    temperature=temperature,
                )
            except urllib.error.HTTPError as exc:
                err_body = ""
                try:
                    err_body = exc.read().decode("utf-8", errors="replace")
                except Exception:
                    err_body = str(exc)

                clean_msg, retry_seconds = _parse_gemini_error(err_body, exc.code)
                logger.warning("Gemini HTTP %s on model %s: %s", exc.code, model_name, clean_msg[:220])

                # If url_context is rejected on a model, retry without url_context before giving up
                if exc.code == 400 and enable_url_context:
                    try:
                        return self._invoke_model(
                            model_name=model_name,
                            system_instruction=system_instruction,
                            parts=parts,
                            enable_search=enable_search,
                            enable_url_context=False,
                            expect_json=expect_json,
                            temperature=temperature,
                        )
                    except Exception:
                        pass

                is_rate_or_transient = exc.code in {429, 500, 502, 503, 504}
                mapped_status = 429 if exc.code == 429 else (502 if exc.code >= 500 else exc.code)
                last_error = GeminiClientError(
                    clean_msg,
                    status_code=mapped_status,
                    retryable=is_rate_or_transient,
                )

                has_more_models = idx < len(candidates) - 1
                if exc.code == 429 and enable_search:
                    raise last_error from exc
                if exc.code in {404, 429, 500, 502, 503, 504} and has_more_models:
                    # Brief pause before failing over to next model tier
                    time.sleep(min(retry_seconds, 1.0) if retry_seconds else 0.35)
                    continue
                raise last_error from exc
            except urllib.error.URLError as exc:
                last_error = GeminiClientError(
                    f"Network error contacting Gemini API: {exc.reason}",
                    status_code=504,
                    retryable=True,
                )
                if idx < len(candidates) - 1:
                    time.sleep(0.35)
                    continue
                raise last_error from exc
            except TimeoutError as exc:
                last_error = GeminiClientError(
                    "Gemini API request timed out.",
                    status_code=504,
                    retryable=True,
                )
                if idx < len(candidates) - 1:
                    time.sleep(0.35)
                    continue
                raise last_error from exc

        if last_error:
            raise last_error
        raise GeminiClientError("Gemini API invocation failed across all candidate models.", status_code=502, retryable=True)
