from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any, Dict

from app.agents.base_agent import BaseVerificationAgent
from app.agents.video_information import build_multimodal_video_parts
from app.schemas.agent_schemas import (
    AnalysisInput,
    AudioAnalysisOutput,
    VideoInformationOutput,
    clamp_confidence,
    parse_json_object,
)
from app.services.gemini_client import GeminiClientError
from app.services.video_ingestion import VideoIngestionArtifact

VALID_VOICE_TYPES = {
    "natural_human_speech",
    "traditional_voice_acting",
    "synthetic_or_cloned_voice",
    "music_or_ambient_only",
    "inaccessible",
}


@dataclass
class AudioAnalysisInput:
    submission: AnalysisInput
    video_info: VideoInformationOutput
    artifact: VideoIngestionArtifact


class AudioAnalysisAgent(BaseVerificationAgent[AudioAnalysisInput, AudioAnalysisOutput]):
    """Agent 4 — Analyzes accessible audio/speech characteristics for synthetic vs natural vocal cues."""

    agent_name = "AUDIO_ANALYSIS"
    sequence_order = 4

    SYSTEM_PROMPT = (
        "You are Agent 4 (Audio Analysis Agent) in Yaali Detector. "
        "Listen carefully to the audio track of the attached video or extracted audio sample. "
        "Examine speech cadence, breathing/micro-pauses, natural room acoustics, vocal emotion, ambient background noise, "
        "or conversely robotic vocoder metallic shimmer, flattened prosody, unnatural cadence resets, or TTS voice-cloning artifacts. "
        "RULES:\n"
        "- Do NOT classify ordinary human speech with normal mic/camera compression as synthetic.\n"
        "- Recognize studio voice acting or soundtrack music in traditional cartoons as 'traditional_voice_acting' or 'music_or_ambient_only', NOT AI cloning, unless clear TTS artifacts are heard.\n"
        "- If you cannot hear any audio stream (e.g., silent clip or audio track unavailable), honestly report 'inaccessible' and do not invent spoken words or vocal traits.\n"
        "Return strict JSON with keys:\n"
        "- speech_present (boolean)\n"
        "- voice_classification ('natural_human_speech'|'traditional_voice_acting'|'synthetic_or_cloned_voice'|'music_or_ambient_only'|'inaccessible')\n"
        "- audio_findings (2-4 concrete observations string[]; include approximate time window if a vocal/acoustic shift is clearly heard, never invent timestamps)\n"
        "- synthetic_voice_indicators (string[], empty if none observed; cite approximate time window only when directly heard)\n"
        "- audio_authenticity_score (integer 1-99; higher = authentic human/studio audio, lower = synthetic/TTS artifacts)\n"
        "- limitations (string[])\n"
        "- agent_summary (1-2 clear sentences)"
    )

    def summarize_input(self, agent_input: AudioAnalysisInput) -> Dict[str, Any]:
        return {
            "audioAccessible": agent_input.artifact.audio_accessible,
            "hasAudioBytes": bool(agent_input.artifact.audio_base64),
            "nativeVideoUri": agent_input.artifact.native_video_uri_eligible,
        }

    def serialize_output(self, output: AudioAnalysisOutput) -> Dict[str, Any]:
        return output.to_dict()

    def run_once(self, agent_input: AudioAnalysisInput) -> AudioAnalysisOutput:
        artifact = agent_input.artifact
        has_inline_video = bool(
            artifact.downloaded_video_base64
            or (
                agent_input.submission.file_data_base64
                and agent_input.submission.mime_type.lower().startswith("video/")
            )
        )
        can_inspect_audio = bool(
            artifact.accessible
            and artifact.audio_accessible
            and (artifact.native_video_uri_eligible or artifact.audio_base64 or has_inline_video)
        )

        if not can_inspect_audio:
            reason = (
                "Audio stream is unavailable or the video contains no audio track."
                if artifact.accessible
                else (agent_input.video_info.access_notes or "Video and audio streams are inaccessible.")
            )
            return AudioAnalysisOutput(
                audio_inspected=False,
                speech_present=False,
                voice_classification="inaccessible",
                audio_findings=[reason],
                synthetic_voice_indicators=[],
                audio_authenticity_score=50,
                limitations=[reason],
                agent_summary=f"Audio analysis skipped: {reason}",
            )

        parts = build_multimodal_video_parts(
            artifact,
            agent_input.submission,
            include_video_uri=bool(artifact.native_video_uri_eligible or (has_inline_video and not artifact.audio_base64)),
            include_frames=False,
            include_audio=bool(artifact.audio_base64),
        )
        parts.append(
            {
                "text": (
                    "Analyze the audio track of this video. Assess whether speech is present, whether it reflects "
                    "natural human speech, studio voice acting, music/ambient sound, or synthetic TTS/cloned audio.\n"
                    + json.dumps({"title": agent_input.video_info.title, "channel": agent_input.video_info.channel_name})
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
                artifact.audio_accessible = False
                reason = f"Audio stream could not be accessed due to provider restriction (HTTP {exc.status_code})."
                artifact.access_limitations.append(reason)
                return AudioAnalysisOutput(
                    audio_inspected=False,
                    speech_present=False,
                    voice_classification="inaccessible",
                    audio_findings=[reason],
                    synthetic_voice_indicators=[],
                    audio_authenticity_score=50,
                    limitations=[reason],
                    agent_summary=reason,
                )
            raise

        data = parse_json_object(resp.text)
        voice_cls = str(data.get("voice_classification") or "").strip().lower()
        if voice_cls not in VALID_VOICE_TYPES:
            voice_cls = "natural_human_speech"

        audio_inspected = voice_cls != "inaccessible"
        findings = [str(x).strip() for x in (data.get("audio_findings") or []) if str(x).strip()][:4]
        synth = [str(x).strip() for x in (data.get("synthetic_voice_indicators") or []) if str(x).strip()][:4]
        limitations = [str(x).strip() for x in (data.get("limitations") or []) if str(x).strip()][:3]

        return AudioAnalysisOutput(
            audio_inspected=audio_inspected,
            speech_present=bool(data.get("speech_present")),
            voice_classification=voice_cls,
            audio_findings=findings or ["Audio characteristics evaluated."],
            synthetic_voice_indicators=synth,
            audio_authenticity_score=clamp_confidence(data.get("audio_authenticity_score"), fallback=70),
            limitations=limitations,
            agent_summary=str(data.get("agent_summary") or "").strip()
            or f"Audio assessment: {voice_cls.replace('_', ' ')}.",
        )
