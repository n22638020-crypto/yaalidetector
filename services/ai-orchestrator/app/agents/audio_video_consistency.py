from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any, Dict

from app.agents.base_agent import BaseVerificationAgent
from app.agents.video_information import build_multimodal_video_parts
from app.schemas.agent_schemas import (
    AnalysisInput,
    AudioAnalysisOutput,
    AudioVideoConsistencyOutput,
    VisualAnalysisOutput,
    clamp_confidence,
    parse_json_object,
)
from app.services.gemini_client import GeminiClientError
from app.services.video_ingestion import VideoIngestionArtifact

VALID_SYNC_STATES = {
    "consistent",
    "animated_sync_consistent",
    "mismatch_detected",
    "not_applicable",
    "inaccessible",
}


@dataclass
class AudioVideoConsistencyInput:
    submission: AnalysisInput
    visual: VisualAnalysisOutput
    audio: AudioAnalysisOutput
    artifact: VideoIngestionArtifact


class AudioVideoConsistencyAgent(
    BaseVerificationAgent[AudioVideoConsistencyInput, AudioVideoConsistencyOutput]
):
    """Agent 5 — Analyzes speech-to-lip alignment and temporal consistency across video & audio."""

    agent_name = "AUDIO_VIDEO_CONSISTENCY"
    sequence_order = 5

    SYSTEM_PROMPT = (
        "You are Agent 5 (Audio-Video Consistency Agent) in Yaali Detector. "
        "Compare the visual track and the audio track together. Check: "
        "(1) Speech-to-lip/jaw/facial alignment for human speakers; "
        "(2) Deliberate character mouth-flap/sound-effect sync for traditional animation (note: classic cartoons naturally have stylized 2D mouth poses and do NOT look like photorealistic lip sync — mark that 'animated_sync_consistent', NOT a deepfake mismatch!); "
        "(3) Audio-visual desync, dubbed AI mouth warping, unnaturally frozen cheeks/neck during speech, or abrupt temporal discontinuities across frames. "
        "(4) If there is no visible speaker or speech (music/scenery/narration only), mark 'not_applicable' cleanly. "
        "Return strict JSON with keys:\n"
        "- sync_assessment ('consistent'|'animated_sync_consistent'|'mismatch_detected'|'not_applicable'|'inaccessible')\n"
        "- lip_sync_notes (1-2 sentences)\n"
        "- temporal_consistency_notes (1-2 sentences)\n"
        "- consistency_score (1-99 integer)\n"
        "- mismatches_detected (string[], empty if none; reference the specific frame index or approximate timestamp when a lip-sync lag, mouth warp, or jump cut is directly observed)\n"
        "- limitations (string[])\n"
        "- agent_summary (1-2 sentences)"
    )

    def summarize_input(self, agent_input: AudioVideoConsistencyInput) -> Dict[str, Any]:
        return {
            "visualInspected": agent_input.visual.visual_inspected,
            "audioInspected": agent_input.audio.audio_inspected,
            "mediaStyle": agent_input.visual.media_style,
        }

    def serialize_output(self, output: AudioVideoConsistencyOutput) -> Dict[str, Any]:
        return output.to_dict()

    def run_once(self, agent_input: AudioVideoConsistencyInput) -> AudioVideoConsistencyOutput:
        artifact = agent_input.artifact
        has_inline_video = bool(
            artifact.downloaded_video_base64
            or (
                agent_input.submission.file_data_base64
                and agent_input.submission.mime_type.lower().startswith("video/")
            )
        )
        can_compare_av = bool(
            agent_input.visual.visual_inspected
            and agent_input.audio.audio_inspected
            and (
                artifact.native_video_uri_eligible
                or has_inline_video
                or (artifact.frames and artifact.audio_base64)
            )
        )

        if not can_compare_av:
            reason = (
                "Full synchronized audio-video comparison could not be executed because either the video stream or audio track was unavailable."
            )
            return AudioVideoConsistencyOutput(
                consistency_inspected=False,
                sync_assessment="inaccessible",
                lip_sync_notes=reason,
                temporal_consistency_notes=(
                    "Evaluated visual frames only."
                    if agent_input.visual.visual_inspected
                    else "Temporal frames inaccessible."
                ),
                consistency_score=50,
                mismatches_detected=[],
                limitations=[reason],
                agent_summary=reason,
            )

        parts = build_multimodal_video_parts(
            artifact,
            agent_input.submission,
            include_video_uri=bool(artifact.native_video_uri_eligible or has_inline_video),
            include_frames=True,
            include_audio=bool(artifact.audio_base64),
        )
        parts.append(
            {
                "text": (
                    "Evaluate speech-lip synchronization and frame-to-frame temporal consistency based on the attached media "
                    "and prior Visual & Audio observations:\n"
                    + json.dumps(
                        {
                            "visual": {
                                "media_style": agent_input.visual.media_style,
                                "facial_and_motion_notes": agent_input.visual.facial_and_motion_notes,
                            },
                            "audio": {
                                "speech_present": agent_input.audio.speech_present,
                                "voice_classification": agent_input.audio.voice_classification,
                            },
                        }
                    )
                )
            }
        )

        try:
            resp = self.gemini_client.generate(
                system_instruction=self.SYSTEM_PROMPT,
                parts=parts,
                expect_json=True,
                temperature=0.1,
            )
        except GeminiClientError as exc:
            if exc.status_code in {400, 403, 404}:
                reason = f"Audio-video stream comparison blocked by provider playback restriction (HTTP {exc.status_code})."
                return AudioVideoConsistencyOutput(
                    consistency_inspected=False,
                    sync_assessment="inaccessible",
                    lip_sync_notes=reason,
                    temporal_consistency_notes=reason,
                    consistency_score=50,
                    mismatches_detected=[],
                    limitations=[reason],
                    agent_summary=reason,
                )
            raise

        data = parse_json_object(resp.text)
        sync_state = str(data.get("sync_assessment") or "").strip().lower()
        if sync_state not in VALID_SYNC_STATES:
            sync_state = "consistent"

        return AudioVideoConsistencyOutput(
            consistency_inspected=sync_state != "inaccessible",
            sync_assessment=sync_state,
            lip_sync_notes=str(data.get("lip_sync_notes") or "").strip()
            or "Evaluated speech alignment against visible facial/character motion.",
            temporal_consistency_notes=str(data.get("temporal_consistency_notes") or "").strip()
            or "Temporal transition stability inspected across frames.",
            consistency_score=clamp_confidence(data.get("consistency_score"), fallback=72),
            mismatches_detected=[str(x).strip() for x in (data.get("mismatches_detected") or []) if str(x).strip()][:4],
            limitations=[str(x).strip() for x in (data.get("limitations") or []) if str(x).strip()][:3],
            agent_summary=str(data.get("agent_summary") or "").strip()
            or f"Audio-video sync status: {sync_state.replace('_', ' ')}.",
        )
