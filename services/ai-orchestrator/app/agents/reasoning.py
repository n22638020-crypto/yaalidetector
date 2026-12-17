from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any, Dict, List

from app.agents.base_agent import BaseVerificationAgent
from app.schemas.agent_schemas import (
    BiasAndContextOutput,
    ClaimExtractionOutput,
    CrossVerificationOutput,
    ReasoningOutput,
    SourceVerificationOutput,
    VALID_SIGNAL_STATUSES,
    clamp_confidence,
    normalize_verdict,
    parse_json_object,
)


@dataclass
class ReasoningInput:
    claims: ClaimExtractionOutput
    sources: SourceVerificationOutput
    cross_check: CrossVerificationOutput
    bias_context: BiasAndContextOutput


class ReasoningAgent(BaseVerificationAgent[ReasoningInput, ReasoningOutput]):
    agent_name = "REASONING"
    sequence_order = 6

    SYSTEM_PROMPT = (
        "You are Agent 6 (Reasoning Agent) inside Yali Detector. Synthesize all structured findings from Claim Extraction, "
        "Source Verification, Cross-Verification, and Bias & Context into transparent forensic signals and calibrated uncertainty. "
        "Never exaggerate confidence when evidence is sparse. Return strict JSON with keys: structured_arguments (string[]), "
        "signals (array of {label, status ('pass'|'warning'|'alert'), detail}), uncertainty_factors (string[]), "
        "recommended_verdict ('Likely False'|'Manipulated'|'Likely Real'|'Uncertain'), recommended_confidence (1-99 integer)."
    )

    def summarize_input(self, agent_input: ReasoningInput) -> Dict[str, Any]:
        return {
            "consistencyScore": agent_input.cross_check.consistency_score,
            "contextRisk": agent_input.bias_context.context_risk_level,
            "verifiedSourcesCount": len(agent_input.sources.verified_sources),
        }

    def serialize_output(self, output: ReasoningOutput) -> Dict[str, Any]:
        return output.to_dict()

    def run_once(self, agent_input: ReasoningInput) -> ReasoningOutput:
        payload = {
            "claims": agent_input.claims.to_dict(),
            "sources": agent_input.sources.to_dict(),
            "cross_verification": agent_input.cross_check.to_dict(),
            "bias_and_context": agent_input.bias_context.to_dict(),
        }
        resp = self.gemini_client.generate(
            system_instruction=self.SYSTEM_PROMPT,
            parts=[{"text": "Synthesize forensic reasoning and verification signals:\n" + json.dumps(payload)}],
            expect_json=True,
            temperature=0.15,
        )
        data = parse_json_object(resp.text)

        normalized_signals: List[Dict[str, str]] = []
        for raw_sig in data.get("signals") or []:
            if not isinstance(raw_sig, dict):
                continue
            status = str(raw_sig.get("status") or "warning").strip().lower()
            if status not in VALID_SIGNAL_STATUSES:
                status = "warning"
            label = str(raw_sig.get("label") or "").strip()
            detail = str(raw_sig.get("detail") or "").strip()
            if label and detail:
                normalized_signals.append({"label": label, "status": status, "detail": detail})

        if not normalized_signals:
            normalized_signals = [
                {
                    "label": "Source Provenance",
                    "status": "pass" if agent_input.sources.verified_sources else "warning",
                    "detail": agent_input.sources.provenance_summary,
                },
                {
                    "label": "Context Alignment",
                    "status": "alert" if agent_input.bias_context.context_risk_level == "High" else "warning",
                    "detail": agent_input.bias_context.framing_assessment,
                },
            ]

        return ReasoningOutput(
            structured_arguments=[str(x).strip() for x in (data.get("structured_arguments") or []) if str(x).strip()][:5],
            signals=normalized_signals[:5],
            uncertainty_factors=[str(x).strip() for x in (data.get("uncertainty_factors") or []) if str(x).strip()][:4],
            recommended_verdict=normalize_verdict(data.get("recommended_verdict")),
            recommended_confidence=clamp_confidence(data.get("recommended_confidence"), fallback=58),
        )
