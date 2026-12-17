from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any, Dict, List

from app.agents.base_agent import BaseVerificationAgent
from app.schemas.agent_schemas import (
    AnalysisInput,
    ClaimExtractionOutput,
    EvidenceResearchOutput,
    GroundedEvidenceItem,
    is_valid_http_url,
    parse_json_object,
)


@dataclass
class EvidenceResearchInput:
    submission: AnalysisInput
    extracted_claims: ClaimExtractionOutput


class EvidenceResearchAgent(BaseVerificationAgent[EvidenceResearchInput, EvidenceResearchOutput]):
    agent_name = "EVIDENCE_RESEARCH"
    sequence_order = 2

    SYSTEM_PROMPT = (
        "You are Agent 2 (Evidence Research Agent) inside Yali Detector. Using available search and URL context tools, "
        "gather real corroborating or refuting context for the extracted claims. CRITICAL RULE: Never invent URLs, "
        "articles, or citations. If no live external evidence is found, state the evidence gaps honestly. "
        "Return JSON with keys: evidence_summaries (array of {title, url, snippet}), evidence_gaps (string[])."
    )

    def summarize_input(self, agent_input: EvidenceResearchInput) -> Dict[str, Any]:
        return {
            "primaryClaim": agent_input.extracted_claims.primary_claim[:220],
            "url": agent_input.submission.url,
            "hasMediaBytes": bool(agent_input.submission.file_data_base64),
        }

    def serialize_output(self, output: EvidenceResearchOutput) -> Dict[str, Any]:
        return output.to_dict()

    def run_once(self, agent_input: EvidenceResearchInput) -> EvidenceResearchOutput:
        submission = agent_input.submission
        claims = agent_input.extracted_claims

        # Enable live web grounding when analyzing URLs/claims (or text-augmented submissions without raw binary blobs)
        use_search = not bool(submission.file_data_base64)
        use_url_ctx = use_search and bool(submission.url)

        parts: List[Dict[str, Any]] = []
        if submission.file_data_base64 and submission.mime_type:
            parts.append(
                {
                    "inlineData": {
                        "mimeType": submission.mime_type,
                        "data": submission.file_data_base64,
                    }
                }
            )

        parts.append(
            {
                "text": (
                    "Investigate real public reporting, provenance context, or forensic evidence for:\n"
                    + json.dumps(
                        {
                            "url": submission.url,
                            "primary_claim": claims.primary_claim,
                            "sub_claims": claims.sub_claims,
                            "verification_questions": claims.verification_questions,
                        }
                    )
                    + "\nRespond with strict JSON only: {\"evidence_summaries\": [{\"title\": \"\", \"url\": \"\", \"snippet\": \"\"}], \"evidence_gaps\": [\"\"]}."
                )
            }
        )

        search_quota_limited = False
        try:
            resp = self.gemini_client.generate(
                system_instruction=self.SYSTEM_PROMPT,
                parts=parts,
                enable_search=use_search,
                enable_url_context=use_url_ctx,
                expect_json=False,
                temperature=0.1,
            )
        except Exception as exc:
            status_code = getattr(exc, "status_code", None)
            if use_search and status_code in {400, 403, 429}:
                search_quota_limited = True
                resp = self.gemini_client.generate(
                    system_instruction=(
                        self.SYSTEM_PROMPT
                        + " Note: Live web search grounding is temporarily unavailable for this request; "
                        "do NOT output any external URLs and state the search-grounding limitation in evidence_gaps."
                    ),
                    parts=parts,
                    enable_search=False,
                    enable_url_context=False,
                    expect_json=True,
                    temperature=0.1,
                )
            else:
                raise

        parsed: Dict[str, Any] = {}
        try:
            parsed = parse_json_object(resp.text)
        except Exception:
            parsed = {"evidence_summaries": [], "evidence_gaps": ["Search tool returned unstructured notes."]}

        # Only accept URLs grounded by Gemini's real groundingChunks OR the exact submitted URL
        allowed_urls = {src.url for src in resp.grounding_sources if is_valid_http_url(src.url)}
        if submission.url and is_valid_http_url(submission.url):
            allowed_urls.add(submission.url)

        items: List[GroundedEvidenceItem] = []
        seen_urls = set()

        for gsrc in resp.grounding_sources:
            if is_valid_http_url(gsrc.url) and gsrc.url not in seen_urls:
                seen_urls.add(gsrc.url)
                items.append(
                    GroundedEvidenceItem(
                        title=gsrc.title or gsrc.url,
                        url=gsrc.url,
                        snippet="Verified via Gemini Google Search grounding.",
                        source_type="Verified Search Source",
                    )
                )

        raw_summaries = parsed.get("evidence_summaries") or []
        if isinstance(raw_summaries, list):
            for entry in raw_summaries:
                if not isinstance(entry, dict):
                    continue
                candidate_url = str(entry.get("url") or "").strip()
                snippet = str(entry.get("snippet") or "").strip()
                title = str(entry.get("title") or candidate_url).strip()
                if candidate_url in allowed_urls and candidate_url not in seen_urls:
                    seen_urls.add(candidate_url)
                    items.append(
                        GroundedEvidenceItem(
                            title=title or candidate_url,
                            url=candidate_url,
                            snippet=snippet or "Referenced in submission or search grounding.",
                            source_type="Submitted Reference" if candidate_url == submission.url else "Verified Search Source",
                        )
                    )

        gaps = [str(g).strip() for g in (parsed.get("evidence_gaps") or []) if str(g).strip()][:5]
        if search_quota_limited:
            quota_note = "Live Google Search grounding quota was unavailable for the active API key; analysis relies on model verification without live web citations."
            if quota_note not in gaps:
                gaps.insert(0, quota_note)
        if not items and not gaps:
            gaps = ["No external web citations were returned by live search grounding for this submission."]

        return EvidenceResearchOutput(
            evidence_items=items[:8],
            grounding_queries=resp.search_queries[:5],
            evidence_gaps=gaps,
            grounding_available=bool(resp.grounding_sources),
        )
