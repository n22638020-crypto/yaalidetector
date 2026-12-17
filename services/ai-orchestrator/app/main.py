from __future__ import annotations

import hashlib
import hmac
import json
import logging
import os
import time
from typing import Optional

from fastapi import FastAPI, Header, HTTPException, Request
from pydantic import BaseModel, Field

from app.config import load_config
from app.orchestrator.central_orchestrator import CentralOrchestrator, PipelineExecutionError
from app.schemas.agent_schemas import AnalysisInput

logging.basicConfig(level=logging.INFO)
app = FastAPI(title="Yali Detector Seven-Agent AI Orchestrator", version="1.0.0")


class OrchestrateRequestModel(BaseModel):
    mode: str = Field(default="url")
    url: str = Field(default="")
    claim: str = Field(default="")
    fileName: str = Field(default="")
    mimeType: str = Field(default="")
    fileDataBase64: str = Field(default="")
    toolFocus: str = Field(default="Media Verification & Deepfake Detection")
    modelName: str = Field(default="")


def verify_internal_service_hmac(
    service_name: Optional[str],
    timestamp_header: Optional[str],
    signature_header: Optional[str],
    payload_dict: dict,
) -> None:
    secret = os.environ.get("INTERNAL_HMAC_SECRET", "").strip()
    if not secret:
        return
    if not service_name or not timestamp_header or not signature_header:
        raise HTTPException(status_code=401, detail="Missing internal service authentication headers.")
    try:
        ts_ms = int(timestamp_header)
    except ValueError as exc:
        raise HTTPException(status_code=401, detail="Invalid timestamp header.") from exc

    if abs(int(time.time() * 1000) - ts_ms) > 5 * 60 * 1000:
        raise HTTPException(status_code=401, detail="Internal service signature expired.")

    canonical = f"{service_name}:{timestamp_header}:{json.dumps(payload_dict, separators=(',', ':'))}"
    expected = hmac.new(secret.encode("utf-8"), canonical.encode("utf-8"), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, signature_header.strip()):
        raise HTTPException(status_code=401, detail="Invalid internal service signature.")


@app.get("/internal/ai/health")
def health() -> dict:
    cfg = load_config()
    return {
        "status": "ok",
        "service": "yali-ai-orchestrator",
        "agents": 7,
        "model": cfg.gemini_model,
    }


@app.post("/internal/ai/orchestrate")
async def orchestrate(
    body: OrchestrateRequestModel,
    request: Request,
    x_service_name: Optional[str] = Header(default=None),
    x_service_timestamp: Optional[str] = Header(default=None),
    x_service_signature: Optional[str] = Header(default=None),
) -> dict:
    signed_subset = {
        "mode": body.mode,
        "url": body.url,
        "claim": body.claim,
        "fileName": body.fileName,
        "toolFocus": body.toolFocus,
    }
    verify_internal_service_hmac(
        x_service_name,
        x_service_timestamp,
        x_service_signature,
        signed_subset,
    )

    cfg = load_config()
    orchestrator = CentralOrchestrator(cfg)
    submission = AnalysisInput.from_dict(body.model_dump())

    try:
        report = orchestrator.run(submission)
        return report.to_contract_dict()
    except PipelineExecutionError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail={
                "error": str(exc),
                "errorCode": exc.error_code,
                "requiresUpload": exc.requires_upload,
                "agentExecutions": [r.to_contract_dict() for r in exc.executions],
            },
        ) from exc
