from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any, Dict, List

from app.agents.base_agent import BaseVerificationAgent
from app.agents.video_information import build_multimodal_video_parts
from app.schemas.agent_schemas import (
    AnalysisInput,
    VideoInformationOutput,
    VisualAnalysisOutput,
    clamp_confidence,
    parse_json_object,
)
from app.services.gemini_client import GeminiClientError
from app.services.video_ingestion import VideoIngestionArtifact

VALID_MEDIA_STYLES = {
    "real_footage",
    "traditional_animation",
    "ai_generated_video",
    "hybrid_or_edited",
    "inaccessible",
}

VALID_FRAME_STATUSES = {
    "authentic",
    "suspicious",
    "synthetic",
    "inspected",
}


@dataclass
class VisualAnalysisInput:
    submission: AnalysisInput
    video_info: VideoInformationOutput
    artifact: VideoIngestionArtifact


class VisualAnalysisAgent(BaseVerificationAgent[VisualAnalysisInput, VisualAnalysisOutput]):
    """Agent 2 — Analyzes video frames and stream visuals for realism, style, and visual anomalies."""

    agent_name = "VISUAL_ANALYSIS"
    sequence_order = 2

    SYSTEM_PROMPT = (
        "You are Agent 2 (Visual Analysis Agent) in Yaali Detector's forensic video pipeline. "
        "Inspect the provided video stream and/or extracted keyframes objectively. "
        "Distinguish carefully between: (1) 'real_footage' (live-action camera recording of real people/places), "
        "(2) 'traditional_animation' (hand-drawn 2D cartoons, classic studio animation, flash/vector cartoons, Pixar/Disney-style 3D CGI animation, anime), "
        "(3) 'ai_generated_video' (synthetic diffusion/neural video or AI-generated cartoon/animation with generative warping, texture swimming, distorted anatomy, surreal morphing, or unstable geometry), "
        "and (4) 'hybrid_or_edited' (real footage with heavy deepfake/CGI overlays). "
        "CRITICAL RULES:\n"
        "- Do NOT classify traditional studio/hand-drawn cartoons or anime as AI-generated merely because they are animated.\n"
        "- Do NOT assume real-looking faces are authentic without inspecting blinking, micro-expressions, skin texture, teeth/hair stability, and background coherence.\n"
        "- ONLY cite visual observations you directly observe in the provided media/frames.\n"
        "Return strict JSON with keys:\n"
        "- media_style ('real_footage'|'traditional_animation'|'ai_generated_video'|'hybrid_or_edited')\n"
        "- visual_findings (2-5 concrete observations string[])\n"
        "- facial_and_motion_notes (string)\n"
        "- rendering_and_lighting_notes (string)\n"
        "- visual_authenticity_score (integer 1-99; higher = authentic real camera or authentic non-AI traditional animation; lower = synthetic/manipulated)\n"
        "- inconsistencies_detected (string[], empty if none observed)\n"
        "- frame_assessments (array with one entry per provided [Frame N] marker: {frame_index (1-based int matching the provided label), status ('authentic'|'suspicious'|'synthetic'), region (short area label e.g. 'face'|'lips'|'hands'|'background'|'lighting'|'full_frame'), observation (concise 1 sentence stating what looks real or fake in that exact frame)})\n"
        "- limitations (string[])\n"
        "- agent_summary (1-2 clear sentences)"
    )

    def summarize_input(self, agent_input: VisualAnalysisInput) -> Dict[str, Any]:
        return {
            "accessible": agent_input.video_info.accessible,
            "framesCount": len(agent_input.artifact.frames),
            "nativeVideoUri": agent_input.artifact.native_video_uri_eligible,
        }

    def serialize_output(self, output: VisualAnalysisOutput) -> Dict[str, Any]:
        return output.to_dict()

    def run_once(self, agent_input: VisualAnalysisInput) -> VisualAnalysisOutput:
        artifact = agent_input.artifact
        info = agent_input.video_info

        has_visual_payload = bool(
            artifact.accessible
            and (
                artifact.native_video_uri_eligible
                or artifact.downloaded_video_base64
                or len(artifact.frames) >= 2
                or (agent_input.submission.file_data_base64 and agent_input.submission.mime_type.startswith("video/"))
            )
        )
        if not has_visual_payload:
            reason = info.access_notes or "No video stream or multi-frame visual sequence was accessible."
            return VisualAnalysisOutput(
                visual_inspected=False,
                media_style="inaccessible",
                visual_findings=[f"Visual inspection could not be performed: {reason}"],
                facial_and_motion_notes="Not inspected because visual frames were inaccessible.",
                rendering_and_lighting_notes="Not inspected because visual frames were inaccessible.",
                visual_authenticity_score=50,
                inconsistencies_detected=[],
                limitations=[reason],
                agent_summary=f"Visual analysis skipped: {reason}",
            )

        prompt_context = {
            "platform": info.platform,
            "framesProvided": len(artifact.frames),
            "streamAttached": bool(artifact.native_video_uri_eligible or artifact.downloaded_video_base64 or agent_input.submission.file_data_base64),
        }
        instruction_part = {
            "text": (
                "Inspect the attached video stream and/or extracted video frames carefully. Describe concrete visual evidence, "
                "movement dynamics, facial/lip motion, lighting, rendering style, and any synthetic/manipulation anomalies. "
                "NEVER infer authenticity from URL or title metadata.\n"
                + json.dumps(prompt_context)
            )
        }

        resp = None
        used_fallback_frames_only = False
        try:
            parts = build_multimodal_video_parts(
                artifact,
                agent_input.submission,
                include_video_uri=True,
                include_frames=True,
                include_audio=False,
            )
            parts.append(instruction_part)
            resp = self.gemini_client.generate(
                system_instruction=self.SYSTEM_PROMPT,
                parts=parts,
                expect_json=True,
                temperature=0.1,
            )
        except GeminiClientError as exc:
            # Never guess from a single cover thumbnail; require at least 2 distinct timeline frames if stream fails.
            if exc.status_code in {400, 403, 404} and len(artifact.frames) >= 2:
                used_fallback_frames_only = True
                artifact.native_video_uri_eligible = False
                artifact.audio_accessible = False
                artifact.access_limitations.append(
                    f"Direct stream playback permission was denied (HTTP {exc.status_code}); analyzed {len(artifact.frames)} extracted timeline frames only."
                )
                frame_parts = build_multimodal_video_parts(
                    artifact,
                    agent_input.submission,
                    include_video_uri=False,
                    include_frames=True,
                    include_audio=False,
                )
                frame_parts.append(instruction_part)
                resp = self.gemini_client.generate(
                    system_instruction=self.SYSTEM_PROMPT,
                    parts=frame_parts,
                    expect_json=True,
                    temperature=0.1,
                )
            elif exc.status_code in {400, 403, 404}:
                artifact.native_video_uri_eligible = False
                artifact.audio_accessible = False
                reason = f"Video stream access restricted by provider (HTTP {exc.status_code}) and multi-frame video evidence could not be retrieved."
                artifact.access_limitations.append(reason)
                return VisualAnalysisOutput(
                    visual_inspected=False,
                    media_style="inaccessible",
                    visual_findings=[reason],
                    facial_and_motion_notes="Inaccessible due to provider playback restriction.",
                    rendering_and_lighting_notes="Inaccessible due to provider playback restriction.",
                    visual_authenticity_score=50,
                    inconsistencies_detected=[],
                    limitations=[reason],
                    agent_summary=reason,
                )
            else:
                raise

        data = parse_json_object(resp.text)
        media_style = str(data.get("media_style") or "").strip().lower()
        if media_style not in VALID_MEDIA_STYLES:
            media_style = "real_footage"

        findings = [str(x).strip() for x in (data.get("visual_findings") or []) if str(x).strip()][:5]
        inconsistencies = [str(x).strip() for x in (data.get("inconsistencies_detected") or []) if str(x).strip()][:5]
        limitations = [str(x).strip() for x in (data.get("limitations") or []) if str(x).strip()][:4]
        if used_fallback_frames_only:
            limitations.insert(0, "Only static thumbnail keyframes were accessible; continuous temporal frame motion could not be verified.")

        raw_frame_assessments = data.get("frame_assessments") or []
        normalized_assessments: List[Dict[str, Any]] = []
        seen_indices = set()
        if isinstance(raw_frame_assessments, list) and artifact.frames:
            max_idx = len(artifact.frames)
            for item in raw_frame_assessments:
                if not isinstance(item, dict):
                    continue
                try:
                    f_idx = int(item.get("frame_index") or item.get("frameIndex") or 0)
                except (TypeError, ValueError):
                    continue
                if f_idx < 1 or f_idx > max_idx or f_idx in seen_indices:
                    continue
                seen_indices.add(f_idx)
                raw_status = str(item.get("status") or "inspected").strip().lower()
                if raw_status not in VALID_FRAME_STATUSES:
                    raw_status = "inspected"
                region = str(item.get("region") or "").strip()[:40]
                obs = str(item.get("observation") or "").strip()[:260]
                real_frame = artifact.frames[f_idx - 1]
                normalized_assessments.append(
                    {
                        "frameIndex": f_idx,
                        "timestampLabel": real_frame.timestamp_label,
                        "status": raw_status,
                        "region": region,
                        "observation": obs,
                    }
                )
            normalized_assessments.sort(key=lambda x: x["frameIndex"])

        return VisualAnalysisOutput(
            visual_inspected=True,
            media_style=media_style,
            visual_findings=findings or ["Visual inspection completed across accessible media frames."],
            facial_and_motion_notes=str(data.get("facial_and_motion_notes") or "").strip() or "No abnormal facial motion documented.",
            rendering_and_lighting_notes=str(data.get("rendering_and_lighting_notes") or "").strip() or "Lighting and scene rendering reviewed.",
            visual_authenticity_score=clamp_confidence(data.get("visual_authenticity_score"), fallback=70),
            inconsistencies_detected=inconsistencies,
            limitations=limitations,
            agent_summary=str(data.get("agent_summary") or "").strip() or f"Visual classification: {media_style.replace('_', ' ')}.",
            frame_assessments=normalized_assessments,
        )
