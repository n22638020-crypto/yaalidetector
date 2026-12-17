from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any, Dict, List

from app.agents.base_agent import BaseVerificationAgent
from app.schemas.agent_schemas import (
    ClaimExtractionOutput,
    EvidenceResearchOutput,
    SourceVerificationOutput,
    VerifiedSourceRecord,
    extract_domain,
    is_valid_http_url,
    parse_json_object,
)


@dataclass
class SourceVerificationInput:
    submitted_url: str
    claims: ClaimExtractionOutput
    research: EvidenceResearchOutput


class SourceVerificationAgent(BaseVerificationAgent[SourceVerificationInput, SourceVerificationOutput]):
    agent_name = "SOURCE_VERIFICATION"
    sequence_order = 3

    SYSTEM_PROMPT = (
        "You are Agent 3 (Source Verification Agent) inside Yali Detector. Evaluate the credibility, domain reputation, "
        "and primary-source status of ONLY the supplied grounded URLs. Never invent or alter URLs. "
        "Return strict JSON with keys: assessments (array of {url, reliability ('High'|'Medium'|'Reference'), assessment}), "
        "provenance_summary (string)."
    )

    def summarize_input(self, agent_input: SourceVerificationInput) -> Dict[str, Any]:
        return {
            "submittedUrl": agent_input.submitted_url,
            "candidateCount": len(agent_input.research.evidence_items),
        }

    def serialize_output(self, output: SourceVerificationOutput) -> Dict[str, Any]:
        return output.to_dict()

    def run_once(self, agent_input: SourceVerificationInput) -> SourceVerificationOutput:
        candidates = [
            item for item in agent_input.research.evidence_items if is_valid_http_url(item.url)
        ]
        rejected_count = len(agent_input.research.evidence_items) - len(candidates)

        if not candidates:
            return SourceVerificationOutput(
                verified_sources=[],
                rejected_ungrounded_count=rejected_count,
                provenance_summary=(
                    "No external URLs were available to verify; analysis relies strictly on submitted content and internal forensics."
                ),
            )

        payload = {
            "primary_claim": agent_input.claims.primary_claim,
            "sources": [c.to_dict() for c in candidates],
        }
        resp = self.gemini_client.generate(
            system_instruction=self.SYSTEM_PROMPT,
            parts=[{"text": "Assess reliability of these grounded candidate sources:\n" + json.dumps(payload)}],
            expect_json=True,
            temperature=0.1,
        )
        data = parse_json_object(resp.text)

        assessment_by_url: Dict[str, Dict[str, str]] = {}
        for row in data.get("assessments") or []:
            if isinstance(row, dict) and row.get("url"):
                assessment_by_url[str(row["url"]).strip()] = {
                    "reliability": str(row.get("reliability") or "Reference").strip(),
                    "assessment": str(row.get("assessment") or "").strip(),
                }

        verified: List[VerifiedSourceRecord] = []
        for c in candidates:
            info = assessment_by_url.get(c.url, {})
            rel = info.get("reliability") or ("Verified Search Source" if c.source_type == "Verified Search Source" else "Reference")
            if rel not in {"High", "Medium", "Reference", "Verified Search Source"}:
                rel = "Reference"
            verified.append(
                VerifiedSourceRecord(
                    title=c.title or extract_domain(c.url) or c.url,
                    url=c.url,
                    reliability=rel,
                    domain=extract_domain(c.url),
                    assessment=info.get("assessment") or c.snippet,
                )
            )

        return SourceVerificationOutput(
            verified_sources=verified,
            rejected_ungrounded_count=rejected_count,
            provenance_summary=str(
                data.get("provenance_summary")
                or f"Evaluated {len(verified)} grounded reference source(s)."
            ).strip(),
        )
