from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Dict, List

from app.agents.base_agent import BaseVerificationAgent
from app.schemas.agent_schemas import (
    AnalysisInput,
    VideoInformationOutput,
)
from app.services.video_ingestion import (
    VideoIngestionArtifact,
    parse_youtube_url,
    retrieve_youtube_metadata,
)


@dataclass
class VideoInformationInput:
    submission: AnalysisInput
    preloaded_artifact: VideoIngestionArtifact | None = None


def build_multimodal_video_parts(
    artifact: VideoIngestionArtifact,
    submission: AnalysisInput,
    *,
    include_video_uri: bool = True,
    include_frames: bool = True,
    include_audio: bool = False,
    max_frames: int = 6,
) -> List[Dict[str, Any]]:
    """Constructs real Gemini multimodal content parts from acquired video/frame/audio evidence."""
    parts: List[Dict[str, Any]] = []
    video_b64 = artifact.downloaded_video_base64 or (
        submission.file_data_base64
        if submission.mime_type and submission.mime_type.lower().startswith("video/")
        else ""
    )
    video_mime = artifact.downloaded_video_mime_type or submission.mime_type or "video/mp4"

    if include_video_uri and artifact.is_youtube and artifact.accessible and artifact.native_video_uri_eligible and artifact.canonical_url:
        parts.append({"fileData": {"fileUri": artifact.canonical_url}})
    elif include_video_uri and video_b64 and len(video_b64) <= 9 * 1024 * 1024:
        parts.append(
            {
                "inlineData": {
                    "mimeType": video_mime,
                    "data": video_b64,
                }
            }
        )

    if include_frames and artifact.frames:
        for idx, frame in enumerate(artifact.frames[:max_frames], start=1):
            ts_note = f" @ {frame.timestamp_label}" if frame.timestamp_label else ""
            parts.append({"text": f"[Frame {idx}{ts_note} — {frame.label}]"})
            parts.append(frame.to_inline_part())

    if include_audio and artifact.audio_base64 and artifact.audio_mime_type:
        parts.append(
            {
                "inlineData": {
                    "mimeType": artifact.audio_mime_type,
                    "data": artifact.audio_base64,
                }
            }
        )

    return parts


class VideoInformationAgent(BaseVerificationAgent[VideoInformationInput, VideoInformationOutput]):
    """Agent 1 — Validates the URL, retrieves accessible metadata, and checks availability."""

    agent_name = "VIDEO_INFORMATION"
    sequence_order = 1

    def summarize_input(self, agent_input: VideoInformationInput) -> Dict[str, Any]:
        return {
            "mode": agent_input.submission.mode,
            "url": agent_input.submission.url,
            "fileName": agent_input.submission.file_name,
        }

    def serialize_output(self, output: VideoInformationOutput) -> Dict[str, Any]:
        return output.to_dict()

    def run_once(self, agent_input: VideoInformationInput) -> VideoInformationOutput:
        submission = agent_input.submission
        if agent_input.preloaded_artifact is not None:
            artifact = agent_input.preloaded_artifact
        elif submission.mode == "url" and submission.url:
            validation = parse_youtube_url(submission.url)
            if validation.is_youtube:
                artifact = retrieve_youtube_metadata(validation)
            else:
                artifact = VideoIngestionArtifact(
                    is_video_submission=True,
                    is_youtube=False,
                    url_valid=validation.is_valid_url,
                    canonical_url=validation.canonical_url or submission.url,
                    accessible=validation.is_valid_url,
                    access_status="external_video_url" if validation.is_valid_url else "invalid_url",
                    access_reason=(
                        "Non-YouTube external video URL; direct stream extraction is not guaranteed."
                        if validation.is_valid_url
                        else validation.error_reason
                    ),
                    title=submission.url,
                    provider_name="External Video URL",
                )
        else:
            artifact = VideoIngestionArtifact(
                is_video_submission=True,
                is_youtube=False,
                url_valid=True,
                accessible=bool(submission.file_data_base64),
                access_status="uploaded" if submission.file_data_base64 else "unavailable",
                access_reason="" if submission.file_data_base64 else "Uploaded file bytes unavailable.",
                title=submission.file_name or "Uploaded Video",
                provider_name="Direct File Upload",
            )

        if not artifact.url_valid:
            access_notes = artifact.access_reason or "Submitted URL failed validation."
            summary = f"Invalid video URL: {access_notes}"
        elif not artifact.accessible:
            access_notes = artifact.access_reason or "Video is private, deleted, or inaccessible."
            summary = f"Metadata/stream unavailable: {access_notes}"
        else:
            sources_str = ", ".join(artifact.metadata_sources) if artifact.metadata_sources else "Direct inspection"
            dur_text = f" ({artifact.duration_label})" if artifact.duration_label else ""
            channel_text = f" by {artifact.channel_name}" if artifact.channel_name else ""
            access_notes = (
                f"Public metadata retrieved via {sources_str}. "
                "Note: metadata verifies availability and identity only, not content authenticity."
            )
            summary = f"Retrieved metadata for '{artifact.title or artifact.video_id}'{channel_text}{dur_text}."

        return VideoInformationOutput(
            url_valid=artifact.url_valid,
            accessible=artifact.accessible,
            platform="YouTube" if artifact.is_youtube else (artifact.provider_name or "Video"),
            video_id=artifact.video_id,
            canonical_url=artifact.canonical_url or submission.url,
            title=artifact.title or submission.file_name or submission.url or "Untitled Video",
            channel_name=artifact.channel_name,
            channel_url=artifact.channel_url,
            duration_label=artifact.duration_label,
            published_at=artifact.published_at,
            thumbnail_url=artifact.thumbnail_url,
            metadata_sources=list(artifact.metadata_sources),
            access_notes=access_notes,
            agent_summary=summary,
        )
