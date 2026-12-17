from __future__ import annotations

import json
import sys
import unittest
from pathlib import Path

SERVICE_ROOT = Path(__file__).resolve().parent.parent
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from app.config import OrchestratorConfig
from app.orchestrator.central_orchestrator import CentralOrchestrator
from app.schemas.agent_schemas import AnalysisInput
from app.services.gemini_client import GeminiClientError, GeminiResponse, GroundingWebSource


class StubGeminiClient:
    def __init__(self, fail_first_evidence_call: bool = False):
        self.model = "gemini-4-hydrogen"
        self.calls = 0
        self.fail_first_evidence_call = fail_first_evidence_call

    def generate(
        self,
        *,
        system_instruction: str,
        parts: list,
        enable_search: bool = False,
        enable_url_context: bool = False,
        expect_json: bool = True,
        temperature: float = 0.2,
    ) -> GeminiResponse:
        self.calls += 1

        if "Agent 1" in system_instruction:
            if self.fail_first_evidence_call:
                self.fail_first_evidence_call = False
                raise GeminiClientError("Transient 503 backend unavailable", status_code=503, retryable=True)

            return GeminiResponse(
                text=json.dumps(
                    {
                        "primary_claim": "Viral bridge collapse video shows an event from 2025.",
                        "sub_claims": ["Bridge collapsed in 2025."],
                        "entities": ["River Bridge"],
                        "media_type": "Video",
                        "verification_questions": ["When was the video originally published?"],
                    }
                )
            )

        if "Agent 2" in system_instruction:
            return GeminiResponse(
                text=json.dumps(
                    {
                        "evidence_summaries": [
                            {
                                "title": "Invented Fake Site",
                                "url": "https://fabricated.example.invalid/never-grounded",
                                "snippet": "Should be stripped because it was not grounded.",
                            },
                            {
                                "title": "Reuters Archive",
                                "url": "https://www.reuters.com/world/archive-bridge-2019",
                                "snippet": "Original 2019 event confirmed.",
                            },
                        ],
                        "evidence_gaps": ["Original high-res camera metadata unavailable."],
                    }
                ),
                grounding_sources=[
                    GroundingWebSource(
                        title="Reuters Archive",
                        url="https://www.reuters.com/world/archive-bridge-2019",
                    )
                ],
                search_queries=["bridge collapse video 2019 reuters"],
            )

        if "Agent 3" in system_instruction:
            return GeminiResponse(
                text=json.dumps(
                    {
                        "assessments": [
                            {
                                "url": "https://www.reuters.com/world/archive-bridge-2019",
                                "reliability": "High",
                                "assessment": "Established wire archive confirms 2019 event date.",
                            }
                        ],
                        "provenance_summary": "1 high-reliability wire archive corroborated origin.",
                    }
                )
            )

        if "Agent 4" in system_instruction:
            return GeminiResponse(
                text=json.dumps(
                    {
                        "corroborated_points": ["Footage matches a documented 2019 bridge incident."],
                        "contradicted_points": ["Claimed 2025 date is contradicted by archive dates."],
                        "unresolved_points": [],
                        "consistency_score": 28,
                    }
                )
            )

        if "Agent 5" in system_instruction:
            return GeminiResponse(
                text=json.dumps(
                    {
                        "framing_assessment": "Out-of-context repurposing of historical footage.",
                        "manipulation_indicators": ["Temporal misattribution"],
                        "missing_context": ["Original 2019 incident caption omitted."],
                        "context_risk_level": "High",
                    }
                )
            )

        if "Agent 6" in system_instruction:
            return GeminiResponse(
                text=json.dumps(
                    {
                        "structured_arguments": [
                            "Historical Reuters archive documents the same footage in 2019.",
                        ],
                        "signals": [
                            {
                                "label": "Context Match",
                                "status": "alert",
                                "detail": "Footage dates back to 2019 rather than 2025.",
                            }
                        ],
                        "uncertainty_factors": ["Original uploader raw video file not accessible."],
                        "recommended_verdict": "Likely False",
                        "recommended_confidence": 89,
                    }
                )
            )

        return GeminiResponse(
            text=json.dumps(
                {
                    "title": "Out-of-Context 2019 Bridge Footage",
                    "subtitle": "Viral video mislabels a documented 2019 bridge event as 2025.",
                    "mediaType": "Video",
                    "result": "Likely False",
                    "confidence": 89,
                    "summary": "Cross-verification shows the footage originated in 2019 and was reposted with an inaccurate 2025 claim.",
                    "findings": [
                        "Archive coverage matches the footage to a 2019 incident.",
                        "No credible reporting supports a 2025 collapse at that location.",
                    ],
                    "uncertaintyNotes": "Original raw camera EXIF stream was unavailable for direct inspection.",
                }
            )
        )


class CentralOrchestratorTests(unittest.TestCase):
    def test_runs_all_seven_agents_and_drops_fabricated_citations(self) -> None:
        cfg = OrchestratorConfig(
            gemini_api_key="test-key",
            gemini_model="gemini-4-hydrogen",
            gemini_fast_model="gemini-3-flash-preview",
            gemini_fallback_models=("gemini-3-flash-preview", "gemini-3.5-flash-lite"),
            internal_hmac_secret="test-secret",
            agent_timeout_seconds=10.0,
            agent_max_retries=1,
            retry_backoff_seconds=0.01,
            inter_agent_delay_seconds=0.0,
        )
        events = []
        orchestrator = CentralOrchestrator(cfg, gemini_client=StubGeminiClient(fail_first_evidence_call=True))
        report = orchestrator.run(
            AnalysisInput(
                mode="url",
                url="https://social.example.com/clip/123",
                tool_focus="Media Verification & Deepfake Detection",
            ),
            on_event=events.append,
        )

        self.assertEqual(len(events), 14)
        self.assertEqual(
            [e["type"] for e in events[:4]],
            ["agent_started", "agent_completed", "agent_started", "agent_completed"],
        )
        self.assertEqual([e["executionOrder"] for e in events if e["type"] == "agent_completed"], [1, 2, 3, 4, 5, 6, 7])
        self.assertEqual(len(report.agent_executions), 7)
        self.assertEqual([rec.to_contract_dict()["executionOrder"] for rec in report.agent_executions], [1, 2, 3, 4, 5, 6, 7])
        self.assertEqual(report.agent_executions[0].status, "RETRIED")
        self.assertEqual(report.agent_executions[0].retry_count, 1)
        self.assertEqual(report.result, "Likely False")
        self.assertEqual(report.confidence, 89)
        self.assertIn("Original raw camera EXIF", report.uncertainty_notes)

        urls = [src["url"] for src in report.sources]
        self.assertIn("https://www.reuters.com/world/archive-bridge-2019", urls)
        self.assertNotIn("https://fabricated.example.invalid/never-grounded", urls)

    def test_gemini_client_parses_429_json_and_falls_back_to_secondary_model(self) -> None:
        import urllib.error
        from io import BytesIO
        from app.services.gemini_client import GeminiRestClient, _parse_gemini_error

        msg, delay = _parse_gemini_error(
            json.dumps({
                "error": {
                    "code": 429,
                    "message": "Resource exhausted for model.",
                    "details": [{"retryDelay": "2.5s"}],
                }
            }),
            429,
        )
        self.assertEqual(msg, "Resource exhausted for model.")
        self.assertEqual(delay, 2.5)

        client = GeminiRestClient(
            api_key="test-key",
            model="gemini-4-hydrogen",
            fallback_models=("gemini-3-flash-preview",),
        )
        tried_models = []

        def fake_invoke(**kwargs):
            tried_models.append(kwargs["model_name"])
            if kwargs["model_name"] == "gemini-4-hydrogen":
                raise urllib.error.HTTPError(
                    url="https://example.invalid",
                    code=429,
                    msg="Too Many Requests",
                    hdrs={},
                    fp=BytesIO(b'{"error":{"message":"Quota limit"}}'),
                )
            return GeminiResponse(text='{"ok": true}', model_used=kwargs["model_name"])

        client._invoke_model = fake_invoke  # type: ignore[method-assign]
        res = client.generate(system_instruction="sys", parts=[{"text": "hi"}])
        self.assertEqual(tried_models, ["gemini-4-hydrogen", "gemini-3-flash-preview"])
        self.assertEqual(res.model_used, "gemini-3-flash-preview")


if __name__ == "__main__":
    unittest.main()
