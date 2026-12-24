from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any, Dict, List, Union

from app.agents.base_agent import BaseVerificationAgent
from app.schemas.agent_schemas import (
    AiContentDetectionOutput,
    AnalysisInput,
    AudioAnalysisOutput,
    AudioVideoConsistencyOutput,
    BiasAndContextOutput,
    ClaimExtractionOutput,
    CrossVerificationOutput,
    EvidenceVerificationOutput,
    ReasoningOutput,
    SourceVerificationOutput,
    VerificationReportOutput,
    VideoInformationOutput,
    VisualAnalysisOutput,
    clamp_confidence,
    normalize_media_type,
    normalize_verdict,
    normalize_video_verdict,
    parse_json_object,
)
from app.services.video_ingestion import VideoIngestionArtifact


@dataclass
class FinalVerdictInput:
    submission: AnalysisInput
    claims: ClaimExtractionOutput
    sources: SourceVerificationOutput
    cross_check: CrossVerificationOutput
    bias_context: BiasAndContextOutput
    reasoning: ReasoningOutput


@dataclass
class VideoFinalVerdictInput:
    submission: AnalysisInput
    artifact: VideoIngestionArtifact
    video_info: VideoInformationOutput
    visual: VisualAnalysisOutput
    ai_detection: AiContentDetectionOutput
    audio: AudioAnalysisOutput
    av_consistency: AudioVideoConsistencyOutput
    evidence_verification: EvidenceVerificationOutput


VerdictPipelineInput = Union[FinalVerdictInput, VideoFinalVerdictInput]


class FinalVerdictAgent(BaseVerificationAgent[VerdictPipelineInput, VerificationReportOutput]):
    agent_name = "FINAL_VERDICT"
    sequence_order = 7

    SYSTEM_PROMPT = (
        "You are Agent 7 (Final Verdict Agent) inside Yaali Detector. Produce the final forensic report strictly grounded in "
        "verified evidence and explicit uncertainty. NEVER add URLs not present in verified_sources. "
        "Return strict JSON with keys: title (3-7 words), subtitle (1 sentence), mediaType ('Video'|'Image'|'Audio'|'Text'), "
        "result ('Likely False'|'Manipulated'|'Likely Real'|'Uncertain'), confidence (1-99 integer), "
        "summary (2-3 sentences), findings (3-4 strings), uncertaintyNotes (1-2 clear sentences noting evidence limitations)."
    )

    VIDEO_SYSTEM_PROMPT = (
        "You are Agent 7 (Final Verdict Agent) in Yaali Detector's Video Authenticity Detection System. "
        "Produce the final calibrated video authenticity report from all 6 upstream agents.\n"
        "PRIMARY VERDICT MUST BE EXACTLY ONE OF: 'REAL', 'UNREAL', or 'UNCERTAIN'.\n"
        "- REAL: Evidence supports authentic non-synthetic video (including genuine human footage OR authentic non-AI traditional cartoons/animation).\n"
        "- UNREAL: Strong evidence indicates AI-generated video, AI-generated animation, deepfake, or manipulated content.\n"
        "- UNCERTAIN: Accessible media evidence was insufficient, inaccessible, or inconclusive.\n"
        "NEVER invent evidence, citations, or fake confidence. Keep the tone clear, transparent, and non-speculative.\n"
        "Return strict JSON with keys:\n"
        "- result ('REAL'|'UNREAL'|'UNCERTAIN')\n"
        "- confidence (1-99 integer)\n"
        "- confidence_explanation (1-2 sentences explaining precisely what this confidence score means given the accessible evidence)\n"
        "- summary (2-3 concise sentences for the executive summary)\n"
        "- final_explanation (2-4 clear sentences explaining why the verdict was reached)\n"
        "- findings (3-5 key takeaway bullet strings)\n"
        "- uncertainty_notes (1-2 sentences summarizing limitations and uncertainty)\n"
        "- agent_summary (1 sentence summary for Agent 7)"
    )

    def summarize_input(self, agent_input: VerdictPipelineInput) -> Dict[str, Any]:
        if isinstance(agent_input, VideoFinalVerdictInput):
            return {
                "pipeline": "video_forensics",
                "recommendedVerdict": agent_input.evidence_verification.recommended_verdict,
                "recommendedConfidence": agent_input.evidence_verification.recommended_confidence,
                "accessible": agent_input.video_info.accessible,
            }
        return {
            "pipeline": "claim_verification",
            "recommendedVerdict": agent_input.reasoning.recommended_verdict,
            "recommendedConfidence": agent_input.reasoning.recommended_confidence,
            "verifiedSourceCount": len(agent_input.sources.verified_sources),
        }

    def serialize_output(self, output: VerificationReportOutput) -> Dict[str, Any]:
        return {
            "title": output.title,
            "result": output.result,
            "confidence": output.confidence,
            "mediaType": output.media_type,
            "sourceCount": len(output.sources),
        }

    def _run_video_verdict(self, agent_input: VideoFinalVerdictInput) -> VerificationReportOutput:
        ev = agent_input.evidence_verification
        vi = agent_input.video_info

        # If video itself was inaccessible, compile deterministic UNCERTAIN report without speculative LLM classification
        if not vi.accessible or not agent_input.visual.visual_inspected:
            verdict = "UNCERTAIN"
            confidence = ev.recommended_confidence
            limitations = ev.limitations or [vi.access_notes or "Media stream unavailable."]
            confidence_explanation = (
                f"Confidence is {confidence}% because the submitted video could not be accessed or inspected directly; "
                "no visual frames or audio track were available to support a REAL or UNREAL determination."
            )
            final_explanation = (
                f"Yaali Detector classified this submission as UNCERTAIN because {limitations[0]} "
                "Per evidence-integrity policy, authenticity verdicts are never guessed when video frames or audio cannot be verified."
            )
            summary = final_explanation
        else:
            payload = {
                "video_info": vi.to_dict(),
                "visual_analysis": agent_input.visual.to_dict(),
                "ai_content_detection": agent_input.ai_detection.to_dict(),
                "audio_analysis": agent_input.audio.to_dict(),
                "audio_video_consistency": agent_input.av_consistency.to_dict(),
                "evidence_verification": ev.to_dict(),
            }
            resp = self.gemini_client.generate(
                system_instruction=self.VIDEO_SYSTEM_PROMPT,
                parts=[{"text": "Compile final video authenticity report:\n" + json.dumps(payload)}],
                expect_json=True,
                temperature=0.1,
            )
            data = parse_json_object(resp.text)
            verdict = normalize_video_verdict(data.get("result") or ev.recommended_verdict)
            confidence = clamp_confidence(data.get("confidence"), fallback=ev.recommended_confidence)
            limitations = ev.limitations
            confidence_explanation = str(data.get("confidence_explanation") or "").strip() or (
                f"{confidence}% confidence reflects the agreement and quality of accessible visual, AI-artifact, and audio signals."
            )
            summary = str(data.get("summary") or "").strip() or ev.agent_summary
            final_explanation = str(data.get("final_explanation") or "").strip() or summary
            uncertainty_notes = str(data.get("uncertainty_notes") or "").strip()
            findings = [str(x).strip() for x in (data.get("findings") or []) if str(x).strip()][:5]
            agent7_summary = str(data.get("agent_summary") or "").strip() or (
                f"Final verdict {verdict} at {confidence}% confidence."
            )
            return self._build_video_report(
                agent_input=agent_input,
                verdict=verdict,
                confidence=confidence,
                confidence_explanation=confidence_explanation,
                summary=summary,
                final_explanation=final_explanation,
                findings=findings,
                uncertainty_notes=uncertainty_notes,
                limitations=limitations,
                agent7_summary=agent7_summary,
            )

        return self._build_video_report(
            agent_input=agent_input,
            verdict=verdict,
            confidence=confidence,
            confidence_explanation=confidence_explanation,
            summary=summary,
            final_explanation=final_explanation,
            findings=[
                vi.agent_summary,
                agent_input.visual.agent_summary,
                agent_input.audio.agent_summary,
                ev.agent_summary,
            ],
            uncertainty_notes=" ".join(limitations),
            limitations=limitations,
            agent7_summary=f"Issued UNCERTAIN verdict due to inaccessible video stream ({confidence}% confidence).",
        )

    def _build_video_report(
        self,
        *,
        agent_input: VideoFinalVerdictInput,
        verdict: str,
        confidence: int,
        confidence_explanation: str,
        summary: str,
        final_explanation: str,
        findings: List[str],
        uncertainty_notes: str,
        limitations: List[str],
        agent7_summary: str,
    ) -> VerificationReportOutput:
        vi = agent_input.video_info
        vis = agent_input.visual
        ai = agent_input.ai_detection
        aud = agent_input.audio
        av = agent_input.av_consistency
        ev = agent_input.evidence_verification

        verified_sources: List[Dict[str, str]] = []
        if vi.canonical_url and vi.accessible:
            verified_sources.append(
                {
                    "title": f"{vi.platform}: {vi.title}" if vi.title else vi.canonical_url,
                    "url": vi.canonical_url,
                    "reliability": "Primary Submitted Video",
                }
            )
        if vi.channel_url:
            verified_sources.append(
                {
                    "title": f"Channel: {vi.channel_name or 'Creator Channel'}",
                    "url": vi.channel_url,
                    "reliability": "Uploader Channel Profile",
                }
            )

        ai_indicators_out = list(ai.ai_indicators)
        if not ai_indicators_out:
            if ai.classification_category == "traditional_non_ai_animation":
                ai_indicators_out = [
                    "Traditional non-AI animation: No generative AI synthesis artifacts detected; visual characteristics match hand-drawn or studio animation craft."
                ]
            elif ai.classification_category == "authentic_real_footage":
                ai_indicators_out = [
                    "Authentic real footage: No diffusion, morphing, face-swap, or neural rendering artifacts detected in inspected frames."
                ]
            else:
                ai_indicators_out = [ai.distinction_explanation]
        elif ai.distinction_explanation and ai.distinction_explanation not in ai_indicators_out:
            ai_indicators_out.insert(0, ai.distinction_explanation)

        dedup_limitations: List[str] = []
        seen_lim_keys = set()
        for raw_lim in limitations:
            clean_lim = str(raw_lim or "").strip()
            if not clean_lim:
                continue
            norm_key = " ".join(clean_lim.lower().split())[:48]
            if norm_key not in seen_lim_keys:
                seen_lim_keys.add(norm_key)
                dedup_limitations.append(clean_lim)

        agent_summaries = [
            {"agentName": "VIDEO_INFORMATION", "label": "Video Information Agent", "summary": vi.agent_summary},
            {"agentName": "VISUAL_ANALYSIS", "label": "Visual Analysis Agent", "summary": vis.agent_summary},
            {"agentName": "AI_CONTENT_DETECTION", "label": "AI-Generated Content Detection Agent", "summary": ai.agent_summary},
            {"agentName": "AUDIO_ANALYSIS", "label": "Audio Analysis Agent", "summary": aud.agent_summary},
            {"agentName": "AUDIO_VIDEO_CONSISTENCY", "label": "Audio-Video Consistency Agent", "summary": av.agent_summary},
            {"agentName": "EVIDENCE_VERIFICATION", "label": "Evidence Verification Agent", "summary": ev.agent_summary},
            {"agentName": "FINAL_VERDICT", "label": "Final Verdict Agent", "summary": agent7_summary},
        ]

        subtitle_parts = [p for p in [vi.platform, vi.channel_name, vi.duration_label] if p]
        subtitle = " · ".join(subtitle_parts) if subtitle_parts else "Video Authenticity Forensics"

        metric_scores = {
            "visualAuthenticity": vis.visual_authenticity_score if vis.visual_inspected else confidence,
            "audioAuthenticity": aud.audio_authenticity_score if aud.audio_inspected else confidence,
            "avConsistency": av.consistency_score if av.consistency_inspected else confidence,
            "aiLikelihood": ai.ai_likelihood_score if ai.ai_inspection_completed else 50,
        }

        clean_findings = findings or [vis.agent_summary, ai.agent_summary, aud.agent_summary, ev.agent_summary]
        clean_uncertainty = uncertainty_notes or (
            " ".join(dedup_limitations)
            if dedup_limitations
            else "Automated multimodal forensics reflects the accessible video frames and audio stream."
        )

        assessment_by_idx: Dict[int, Dict[str, Any]] = {
            int(a["frameIndex"]): a
            for a in (vis.frame_assessments or [])
            if isinstance(a, dict) and isinstance(a.get("frameIndex"), int)
        }
        extracted_frames_out: List[Dict[str, Any]] = []
        for idx, frame in enumerate(agent_input.artifact.frames[:6], start=1):
            matched = assessment_by_idx.get(idx) or {}
            extracted_frames_out.append(
                {
                    "frameIndex": idx,
                    "label": frame.label,
                    "timestampSeconds": frame.timestamp_seconds,
                    "timestampLabel": frame.timestamp_label,
                    "imageUrl": f"data:{frame.mime_type};base64,{frame.data_base64}",
                    "source": frame.source,
                    "status": str(matched.get("status") or "inspected"),
                    "region": str(matched.get("region") or ""),
                    "observation": str(matched.get("observation") or ""),
                }
            )

        forensic_details = {
            "visual": {
                "inspected": vis.visual_inspected,
                "mediaStyle": vis.media_style,
                "score": vis.visual_authenticity_score if vis.visual_inspected else None,
                "facialAndMotionNotes": vis.facial_and_motion_notes,
                "renderingAndLightingNotes": vis.rendering_and_lighting_notes,
                "inconsistenciesDetected": list(vis.inconsistencies_detected),
            },
            "aiDetection": {
                "inspected": ai.ai_inspection_completed,
                "classificationCategory": ai.classification_category,
                "manipulationClassification": ai.manipulation_classification,
                "aiLikelihoodScore": ai.ai_likelihood_score if ai.ai_inspection_completed else None,
                "nonAiIndicators": list(ai.non_ai_indicators),
                "distinctionExplanation": ai.distinction_explanation,
            },
            "audio": {
                "inspected": aud.audio_inspected,
                "speechPresent": aud.speech_present,
                "voiceClassification": aud.voice_classification,
                "score": aud.audio_authenticity_score if aud.audio_inspected else None,
                "syntheticVoiceIndicators": list(aud.synthetic_voice_indicators),
            },
            "avConsistency": {
                "inspected": av.consistency_inspected,
                "syncAssessment": av.sync_assessment,
                "score": av.consistency_score if av.consistency_inspected else None,
                "lipSyncNotes": av.lip_sync_notes,
                "temporalConsistencyNotes": av.temporal_consistency_notes,
                "mismatchesDetected": list(av.mismatches_detected),
            },
        }

        return VerificationReportOutput(
            title=vi.title or "Video Authenticity Report",
            subtitle=subtitle,
            media_type="Video",
            result=verdict,
            confidence=confidence,
            summary=summary,
            findings=clean_findings,
            signals=ev.signals,
            sources=verified_sources,
            uncertainty_notes=clean_uncertainty,
            thumbnail_url=vi.thumbnail_url,
            confidence_explanation=confidence_explanation,
            visual_findings=vis.visual_findings,
            audio_findings=aud.audio_findings,
            ai_indicators=ai_indicators_out,
            supporting_evidence=ev.supporting_evidence,
            contradicting_evidence=ev.contradicting_evidence,
            agent_summaries=agent_summaries,
            limitations=dedup_limitations,
            final_explanation=final_explanation,
            video_metadata=agent_input.artifact.to_metadata_dict(),
            metric_scores=metric_scores,
            extracted_frames=extracted_frames_out,
            forensic_details=forensic_details,
        )

    def run_once(self, agent_input: VerdictPipelineInput) -> VerificationReportOutput:
        if isinstance(agent_input, VideoFinalVerdictInput):
            return self._run_video_verdict(agent_input)

        payload = {
            "tool_focus": agent_input.submission.tool_focus,
            "claims": agent_input.claims.to_dict(),
            "sources": agent_input.sources.to_dict(),
            "cross_verification": agent_input.cross_check.to_dict(),
            "bias_and_context": agent_input.bias_context.to_dict(),
            "reasoning": agent_input.reasoning.to_dict(),
        }
        resp = self.gemini_client.generate(
            system_instruction=self.SYSTEM_PROMPT,
            parts=[{"text": "Produce final calibrated Yaali Detector verification report:\n" + json.dumps(payload)}],
            expect_json=True,
            temperature=0.1,
        )
        data = parse_json_object(resp.text)

        findings = [str(x).strip() for x in (data.get("findings") or []) if str(x).strip()][:4]
        if not findings:
            findings = (
                agent_input.reasoning.structured_arguments[:4]
                or [agent_input.claims.primary_claim]
            )

        grounded_sources: List[Dict[str, str]] = [
            {
                "title": s.title,
                "url": s.url,
                "reliability": s.reliability,
            }
            for s in agent_input.sources.verified_sources
        ]

        uncertainty_notes = str(
            data.get("uncertaintyNotes")
            or (
                " ".join(agent_input.reasoning.uncertainty_factors)
                if agent_input.reasoning.uncertainty_factors
                else "Confidence reflects currently accessible public grounding and submitted forensic context."
            )
        ).strip()

        return VerificationReportOutput(
            title=str(data.get("title") or "Yaali Detector Forensic Analysis").strip(),
            subtitle=str(
                data.get("subtitle") or agent_input.claims.primary_claim
            ).strip(),
            media_type=normalize_media_type(
                data.get("mediaType") or agent_input.claims.media_type,
                agent_input.submission.mime_type,
            ),
            result=normalize_verdict(
                data.get("result") or agent_input.reasoning.recommended_verdict
            ),
            confidence=clamp_confidence(
                data.get("confidence"),
                fallback=agent_input.reasoning.recommended_confidence,
            ),
            summary=str(
                data.get("summary")
                or agent_input.bias_context.framing_assessment
            ).strip(),
            findings=findings,
            signals=agent_input.reasoning.signals,
            sources=grounded_sources,
            uncertainty_notes=uncertainty_notes,
        )
