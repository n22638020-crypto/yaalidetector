from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any, Dict

from app.agents.base_agent import BaseVerificationAgent
from app.schemas.agent_schemas import (
    ClaimExtractionOutput,
    CrossVerificationOutput,
    EvidenceResearchOutput,
    SourceVerificationOutput,
    clamp_confidence,
    parse_json_object,
)


@dataclass
class CrossVerificationInput:
    claims: ClaimExtractionOutput
    research: EvidenceResearchOutput
    sources: SourceVerificationOutput


class CrossVerificationAgent(BaseVerificationAgent[CrossVerificationInput, CrossVerificationOutput]):
    agent_name = "CROSS_VERIFICATION"
    sequence_order = 4

    SYSTEM_PROMPT = (
        "You are Agent 4 (Cross-Verification Agent) inside Yali Detector. Compare extracted claims against verified "
        "evidence items and identify corroboration, direct contradictions, and unresolved items. Do not invent facts. "
        "Return strict JSON with keys: corroborated_points (string[]), contradicted_points (string[]), "
        "unresolved_points (string[]), consistency_score (1-99 integer)."
    )

    def summarize_input(self, agent_input: CrossVerificationInput) -> Dict[str, Any]:
        return {
            "subClaimsCount": len(agent_input.claims.sub_claims),
            "verifiedSourcesCount": len(agent_input.sources.verified_sources),
        }

    def serialize_output(self, output: CrossVerificationOutput) -> Dict[str, Any]:
        return output.to_dict()

    def run_once(self, agent_input: CrossVerificationInput) -> CrossVerificationOutput:
        payload = {
            "claims": agent_input.claims.to_dict(),
            "evidence_items": [e.to_dict() for e in agent_input.research.evidence_items],
            "evidence_gaps": agent_input.research.evidence_gaps,
            "verified_sources": [s.to_dict() for s in agent_input.sources.verified_sources],
        }
        resp = self.gemini_client.generate(
            system_instruction=self.SYSTEM_PROMPT,
            parts=[{"text": "Cross-verify claims against retrieved evidence:\n" + json.dumps(payload)}],
            expect_json=True,
            temperature=0.15,
        )
        data = parse_json_object(resp.text)

        return CrossVerificationOutput(
            corroborated_points=[str(x).strip() for x in (data.get("corroborated_points") or []) if str(x).strip()][:5],
            contradicted_points=[str(x).strip() for x in (data.get("contradicted_points") or []) if str(x).strip()][:5],
            unresolved_points=[str(x).strip() for x in (data.get("unresolved_points") or []) if str(x).strip()][:5],
            consistency_score=clamp_confidence(data.get("consistency_score"), fallback=50),
        )
