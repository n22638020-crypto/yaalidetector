from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any, Dict, List

from app.agents.base_agent import BaseVerificationAgent
from app.schemas.agent_schemas import (
    AiContentDetectionOutput,
    AudioAnalysisOutput,
    AudioVideoConsistencyOutput,
    EvidenceVerificationOutput,
    VALID_SIGNAL_STATUSES,
    VideoInformationOutput,
    VisualAnalysisOutput,
    clamp_confidence,
    normalize_video_verdict,
    parse_json_object,
)


@dataclass
class EvidenceVerificationInput:
    video_info: VideoInformationOutput
    visual: VisualAnalysisOutput
    ai_detection: AiContentDetectionOutput
    audio: AudioAnalysisOutput
    av_consistency: AudioVideoConsistencyOutput
    access_limitations: List[str]


class EvidenceVerificationAgent(
    BaseVerificationAgent[EvidenceVerificationInput, EvidenceVerificationOutput]
):
    """Agent 6 — Weighs supporting vs contradicting evidence across all 5 upstream video forensics agents."""

    agent_name = "EVIDENCE_VERIFICATION"
    sequence_order = 6

    SYSTEM_PROMPT = (
        "You are Agent 6 (Evidence Verification Agent) in Yaali Detector. "
        "Synthesize all findings from Agents 1–5 (Video Info, Visual Analysis, AI-Generated Content Detection, "
        "Audio Analysis, Audio-Video Consistency) without hallucinating any missing evidence.\n"
        "CLASSIFICATION POLICY (STRICT):\n"
        "1. REAL: Available visual/audio/temporal evidence supports authentic, non-synthetic content. This INCLUDES:\n"
        "   - Authentic real human camera recordings with coherent facial movement, natural speech/acoustics, and consistent A/V sync.\n"
        "   - Authentic traditional animation (hand-drawn 2D cartoons, classic animated films/shorts, anime, studio CGI) with NO generative AI synthesis artifacts.\n"
        "   Do NOT downgrade clear real human videos or traditional cartoons to UNCERTAIN simply because there are no external news articles about them!\n"
        "2. UNREAL: Strong visual/audio/temporal evidence indicates either wholly AI-generated video/animation OR AI-manipulated footage (deepfake face swap, synthetic lip-dubbing, voice cloning, or generative compositing).\n"
        "   Clearly specify in supporting_evidence and agent_summary whether the evidence indicates wholly AI-generated content or localized AI-manipulated content.\n"
        "3. UNCERTAIN: Accessible media evidence is genuinely unavailable, restricted from inspection, or strongly conflicting/inconclusive.\n"
        "NEVER guess REAL or UNREAL when visual inspection did not happen (visual_inspected=false). "
        "NEVER classify a video based only on its URL, title, or metadata.\n"
        "Return strict JSON with keys:\n"
        "- supporting_evidence (2-5 concrete visual/audio strings supporting the recommended verdict)\n"
        "- contradicting_evidence (0-4 concrete strings against the verdict or noting alternative explanations; empty array if none)\n"
        "- reliability_assessment (1-2 sentences evaluating reliability of observed visual/audio signals)\n"
        "- recommended_verdict ('REAL'|'UNREAL'|'UNCERTAIN')\n"
        "- recommended_confidence (integer 1-99; calibrated honestly)\n"
        "- signals (array of 4 objects {label, status ('pass'|'warning'|'alert'), detail})\n"
        "- limitations (string[])\n"
        "- agent_summary (1-2 sentences)"
    )

    def summarize_input(self, agent_input: EvidenceVerificationInput) -> Dict[str, Any]:
        return {
            "accessible": agent_input.video_info.accessible,
            "visualInspected": agent_input.visual.visual_inspected,
            "audioInspected": agent_input.audio.audio_inspected,
            "aiCategory": agent_input.ai_detection.classification_category,
            "aiScore": agent_input.ai_detection.ai_likelihood_score,
        }

    def serialize_output(self, output: EvidenceVerificationOutput) -> Dict[str, Any]:
        return output.to_dict()

    def run_once(self, agent_input: EvidenceVerificationInput) -> EvidenceVerificationOutput:
        # Hard guard: if visual inspection was completely impossible (private/deleted/inaccessible video),
        # enforce UNCERTAIN deterministically rather than allowing speculative classification.
        if not agent_input.video_info.accessible or not agent_input.visual.visual_inspected:
            limitations = list(
                dict.fromkeys(
                    [
                        *agent_input.access_limitations,
                        *agent_input.visual.limitations,
                        *agent_input.audio.limitations,
                    ]
                )
            )
            reason = (
                limitations[0]
                if limitations
                else "Accessible visual and audio frames could not be retrieved for forensic verification."
            )
            return EvidenceVerificationOutput(
                supporting_evidence=[],
                contradicting_evidence=[],
                reliability_assessment=(
                    "Media stream and keyframes were inaccessible; reliable authenticity verification cannot be completed."
                ),
                recommended_verdict="UNCERTAIN",
                recommended_confidence=28,
                signals=[
                    {
                        "label": "Media Accessibility",
                        "status": "alert",
                        "detail": reason,
                    },
                    {
                        "label": "Visual Inspection",
                        "status": "warning",
                        "detail": "No visual frames could be verified from the submitted URL.",
                    },
                    {
                        "label": "Audio Inspection",
                        "status": "warning",
                        "detail": "No audio track could be inspected.",
                    },
                    {
                        "label": "A/V Consistency",
                        "status": "warning",
                        "detail": "Synchronization could not be tested without accessible media streams.",
                    },
                ],
                limitations=limitations or [reason],
                agent_summary=f"Verdict constrained to UNCERTAIN: {reason}",
            )

        payload = {
            "video_info": agent_input.video_info.to_dict(),
            "visual_analysis": agent_input.visual.to_dict(),
            "ai_content_detection": agent_input.ai_detection.to_dict(),
            "audio_analysis": agent_input.audio.to_dict(),
            "audio_video_consistency": agent_input.av_consistency.to_dict(),
            "access_limitations": agent_input.access_limitations,
        }
        resp = self.gemini_client.generate(
            system_instruction=self.SYSTEM_PROMPT,
            parts=[{"text": "Cross-check and verify all multi-agent video forensics evidence:\n" + json.dumps(payload)}],
            expect_json=True,
            temperature=0.1,
        )
        data = parse_json_object(resp.text)

        verdict = normalize_video_verdict(data.get("recommended_verdict"))
        confidence = clamp_confidence(data.get("recommended_confidence"), fallback=68)

        # Deterministic guardrail against false UNREAL on traditional non-AI animation
        if (
            agent_input.ai_detection.classification_category == "traditional_non_ai_animation"
            and agent_input.ai_detection.ai_likelihood_score <= 30
            and not agent_input.ai_detection.ai_indicators
            and agent_input.av_consistency.sync_assessment != "mismatch_detected"
        ):
            if verdict == "UNREAL":
                verdict = "REAL"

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
                    "label": "Visual Forensics",
                    "status": "alert" if verdict == "UNREAL" else "pass",
                    "detail": agent_input.visual.agent_summary,
                },
                {
                    "label": "AI Synthesis Check",
                    "status": "alert" if agent_input.ai_detection.ai_likelihood_score >= 65 else "pass",
                    "detail": agent_input.ai_detection.distinction_explanation,
                },
                {
                    "label": "Audio Forensics",
                    "status": "warning" if not agent_input.audio.audio_inspected else ("alert" if agent_input.audio.synthetic_voice_indicators else "pass"),
                    "detail": agent_input.audio.agent_summary,
                },
                {
                    "label": "A/V Synchronization",
                    "status": "warning" if not agent_input.av_consistency.consistency_inspected else ("alert" if agent_input.av_consistency.mismatches_detected else "pass"),
                    "detail": agent_input.av_consistency.agent_summary,
                },
            ]

        all_limitations = list(
            dict.fromkeys(
                [
                    *[str(x).strip() for x in (data.get("limitations") or []) if str(x).strip()],
                    *agent_input.access_limitations,
                    *agent_input.visual.limitations,
                    *agent_input.audio.limitations,
                    *agent_input.av_consistency.limitations,
                ]
            )
        )[:6]

        return EvidenceVerificationOutput(
            supporting_evidence=[str(x).strip() for x in (data.get("supporting_evidence") or []) if str(x).strip()][:5],
            contradicting_evidence=[str(x).strip() for x in (data.get("contradicting_evidence") or []) if str(x).strip()][:4],
            reliability_assessment=str(data.get("reliability_assessment") or "").strip()
            or "Synthesized cross-modal visual, AI artifact, and audio-synchronization reliability.",
            recommended_verdict=verdict,
            recommended_confidence=confidence,
            signals=normalized_signals[:5],
            limitations=all_limitations,
            agent_summary=str(data.get("agent_summary") or "").strip()
            or f"Evidence synthesis recommends {verdict} ({confidence}% confidence).",
        )
