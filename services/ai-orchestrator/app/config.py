from __future__ import annotations

import os
from dataclasses import dataclass
from typing import Tuple


@dataclass(frozen=True)
class OrchestratorConfig:
    gemini_api_key: str
    gemini_model: str
    gemini_fast_model: str
    gemini_fallback_models: Tuple[str, ...]
    internal_hmac_secret: str
    agent_timeout_seconds: float
    agent_max_retries: int
    retry_backoff_seconds: float
    inter_agent_delay_seconds: float


def load_config() -> OrchestratorConfig:
    raw_fallbacks = os.environ.get(
        "GEMINI_FALLBACK_MODELS",
        "gemini-3-flash-preview,gemini-3.5-flash-lite",
    )
    fallbacks = tuple(m.strip() for m in raw_fallbacks.split(",") if m.strip())
    return OrchestratorConfig(
        gemini_api_key=os.environ.get("GEMINI_API_KEY", "").strip(),
        gemini_model=os.environ.get("GEMINI_MODEL", "gemini-4-hydrogen").strip() or "gemini-4-hydrogen",
        gemini_fast_model=os.environ.get("GEMINI_FAST_MODEL", "gemini-3-flash-preview").strip() or "gemini-3-flash-preview",
        gemini_fallback_models=fallbacks or ("gemini-3-flash-preview", "gemini-3.5-flash-lite"),
        internal_hmac_secret=os.environ.get("INTERNAL_HMAC_SECRET", "").strip(),
        agent_timeout_seconds=float(os.environ.get("AI_AGENT_TIMEOUT_SECONDS", "45")),
        agent_max_retries=int(os.environ.get("AI_AGENT_MAX_RETRIES", "2")),
        retry_backoff_seconds=float(os.environ.get("AI_RETRY_BACKOFF_SECONDS", "1.5")),
        inter_agent_delay_seconds=float(os.environ.get("AI_INTER_AGENT_DELAY_SECONDS", "0.15")),
    )
