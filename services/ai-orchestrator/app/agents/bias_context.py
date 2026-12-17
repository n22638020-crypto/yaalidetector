from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any, Dict, List

from app.agents.base_agent import BaseVerificationAgent
from app.schemas.agent_schemas import (
    AnalysisInput,
    BiasAndContextOutput,
    ClaimExtractionOutput,
    CrossVerificationOutput,
    parse_json_object,
)


@dataclass
class BiasContextInput:
    submission: AnalysisInput
    claims: ClaimExtractionOutput
    cross_check: CrossVerificationOutput


class BiasAndContextAgent(BaseVerificationAgent[BiasContextInput, BiasAndContextOutput]):
    agent_name = "BIAS_AND_CONTEXT"
    sequence_order = 5

    SYSTEM_PROMPT = (
        "You are Agent 5 (Bias and Context Agent) inside Yali Detector. Analyze emotional framing, selective omission, "
        "out-of-context reuse, or media-manipulation signals (deepfake lip/lighting artifacts, synthetic textures, audio splicing). "
        "Return strict JSON with keys: framing_assessment (string), manipulation_indicators (string[]), "
        "missing_context (string[]), context_risk_level ('Low'|'Moderate'|'High')."
    )

    def summarize_input(self, agent_input: BiasContextInput) -> Dict[str, Any]:
        return {
            "toolFocus": agent_input.submission.tool_focus,
            "consistencyScore": agent_input.cross_check.consistency_score,
            "hasMediaBytes": bool(agent_input.submission.file_data_base64),
        }

    def serialize_output(self, output: BiasAndContextOutput) -> Dict[str, Any]:
        return output.to_dict()

    def run_once(self, agent_input: BiasContextInput) -> BiasAndContextOutput:
        parts: List[Dict[str, Any]] = []
        if agent_input.submission.file_data_base64 and agent_input.submission.mime_type:
            parts.append(
                {
                    "inlineData": {
                        "mimeType": agent_input.submission.mime_type,
                        "data": agent_input.submission.file_data_base64,
                    }
                }
            )

        payload = {
            "tool_focus": agent_input.submission.tool_focus,
            "claims": agent_input.claims.to_dict(),
            "cross_verification": agent_input.cross_check.to_dict(),
        }
        parts.append(
            {"text": "Evaluate manipulation cues, framing bias, and missing context:\n" + json.dumps(payload)}
        )

        resp = self.gemini_client.generate(
            system_instruction=self.SYSTEM_PROMPT,
            parts=parts,
            expect_json=True,
            temperature=0.15,
        )
        data = parse_json_object(resp.text)

        risk = str(data.get("context_risk_level") or "Moderate").strip().title()
        if risk not in {"Low", "Moderate", "High"}:
            risk = "Moderate"

        return BiasAndContextOutput(
            framing_assessment=str(
                data.get("framing_assessment")
                or "Evaluated presentation tone and context alignment."
            ).strip(),
            manipulation_indicators=[
                str(x).strip() for x in (data.get("manipulation_indicators") or []) if str(x).strip()
            ][:5],
            missing_context=[
                str(x).strip() for x in (data.get("missing_context") or []) if str(x).strip()
            ][:5],
            context_risk_level=risk,
        )
