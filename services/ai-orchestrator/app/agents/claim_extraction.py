from __future__ import annotations

import json
from typing import Any, Dict, List

from app.agents.base_agent import BaseVerificationAgent
from app.schemas.agent_schemas import (
    AnalysisInput,
    ClaimExtractionOutput,
    normalize_media_type,
    parse_json_object,
)


class ClaimExtractionAgent(BaseVerificationAgent[AnalysisInput, ClaimExtractionOutput]):
    agent_name = "CLAIM_EXTRACTION"
    sequence_order = 1

    SYSTEM_PROMPT = (
        "You are Agent 1 (Claim Extraction Agent) inside Yali Detector's forensic verification pipeline. "
        "Extract the core verifiable claim, atomic sub-claims, named entities, media modality, and concrete "
        "verification questions from the user submission. Never invent claims not grounded in the submission. "
        "Return strict JSON with keys: primary_claim (string), sub_claims (string[]), entities (string[]), "
        "media_type ('Video'|'Image'|'Audio'|'Text'), verification_questions (string[])."
    )

    def summarize_input(self, agent_input: AnalysisInput) -> Dict[str, Any]:
        return {
            "mode": agent_input.mode,
            "hasUrl": bool(agent_input.url),
            "claimLength": len(agent_input.claim),
            "fileName": agent_input.file_name,
            "mimeType": agent_input.mime_type,
            "toolFocus": agent_input.tool_focus,
        }

    def serialize_output(self, output: ClaimExtractionOutput) -> Dict[str, Any]:
        return output.to_dict()

    def run_once(self, agent_input: AnalysisInput) -> ClaimExtractionOutput:
        parts: List[Dict[str, Any]] = []
        if agent_input.file_data_base64 and agent_input.mime_type:
            parts.append(
                {
                    "inlineData": {
                        "mimeType": agent_input.mime_type,
                        "data": agent_input.file_data_base64,
                    }
                }
            )

        summary_prompt = {
            "mode": agent_input.mode,
            "url": agent_input.url,
            "claim": agent_input.claim,
            "fileName": agent_input.file_name,
            "mimeType": agent_input.mime_type,
            "toolFocus": agent_input.tool_focus,
        }
        parts.append(
            {
                "text": (
                    "Extract verifiable forensic claims and target verification questions from this payload:\n"
                    + json.dumps(summary_prompt)
                )
            }
        )

        resp = self.gemini_client.generate(
            system_instruction=self.SYSTEM_PROMPT,
            parts=parts,
            expect_json=True,
            temperature=0.1,
        )
        data = parse_json_object(resp.text)

        primary = str(
            data.get("primary_claim")
            or agent_input.claim
            or agent_input.url
            or agent_input.file_name
            or "Submitted media authenticity claim"
        ).strip()

        sub_claims = [str(x).strip() for x in (data.get("sub_claims") or []) if str(x).strip()][:5]
        if not sub_claims:
            sub_claims = [primary]

        entities = [str(x).strip() for x in (data.get("entities") or []) if str(x).strip()][:8]
        questions = [str(x).strip() for x in (data.get("verification_questions") or []) if str(x).strip()][:5]
        if not questions:
            questions = [f"Can independent reporting or forensic cues verify: {primary}?"]

        return ClaimExtractionOutput(
            primary_claim=primary,
            sub_claims=sub_claims,
            entities=entities,
            media_type=normalize_media_type(data.get("media_type"), agent_input.mime_type),
            verification_questions=questions,
        )
