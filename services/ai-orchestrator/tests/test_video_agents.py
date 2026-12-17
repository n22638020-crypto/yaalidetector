from __future__ import annotations

import json
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

SERVICE_ROOT = Path(__file__).resolve().parent.parent
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from app.config import OrchestratorConfig
from app.orchestrator.central_orchestrator import CentralOrchestrator, PipelineExecutionError
from app.schemas.agent_schemas import AnalysisInput
from app.services.gemini_client import GeminiResponse
from app.services.video_ingestion import (
    VIDEO_ACCESS_UNAVAILABLE_MESSAGE,
    VideoAccessUnavailableError,
    VideoIngestionArtifact,
    acquire_uploaded_video_evidence,
    is_video_submission,
    parse_youtube_url,
)


class FakeSequenceGeminiClient:
    """Deterministic stub client returning structured responses in agent call order."""

    def __init__(self, responses):
        self.responses = list(responses)
        self.calls = []
        self.model = "gemini-4-hydrogen"

    def generate(self, **kwargs):
        self.calls.append(kwargs)
        payload = self.responses.pop(0)
        return GeminiResponse(text=json.dumps(payload), model_used=self.model)


def make_test_config() -> OrchestratorConfig:
    return OrchestratorConfig(
        gemini_api_key="test-key",
        gemini_model="gemini-4-hydrogen",
        gemini_fast_model="gemini-3-flash-preview",
        gemini_fallback_models=("gemini-3-flash-preview",),
        internal_hmac_secret="test-secret",
        agent_timeout_seconds=10.0,
        agent_max_retries=0,
        retry_backoff_seconds=0.0,
        inter_agent_delay_seconds=0.0,
    )


class VideoForensicsPipelineTests(unittest.TestCase):
    def test_youtube_and_social_url_parsing_variants(self):
        watch = parse_youtube_url("https://www.youtube.com/watch?v=jNQXAC9IVRw&t=2s")
        self.assertTrue(watch.is_valid_url)
        self.assertTrue(watch.is_youtube)
        self.assertEqual(watch.video_id, "jNQXAC9IVRw")

        short = parse_youtube_url("https://youtu.be/aqz-KE-bpKQ")
        self.assertTrue(short.is_valid_url)
        self.assertEqual(short.video_id, "aqz-KE-bpKQ")

        shorts = parse_youtube_url("https://www.youtube.com/shorts/abcdefghijk")
        self.assertTrue(shorts.is_valid_url)
        self.assertEqual(shorts.video_id, "abcdefghijk")

        bad = parse_youtube_url("https://www.youtube.com/watch?v=short")
        self.assertFalse(bad.is_valid_url)
        self.assertTrue(bad.is_youtube)

        reel = parse_youtube_url("https://www.instagram.com/reel/C8example123/")
        self.assertTrue(reel.is_valid_url)
        self.assertFalse(reel.is_youtube)
        self.assertEqual(reel.platform, "Instagram")
        self.assertEqual(reel.video_id, "C8example123")
        self.assertTrue(is_video_submission("url", "https://www.instagram.com/reel/C8example123/", "", ""))

        tiktok = parse_youtube_url("https://www.tiktok.com/@creator/video/7345678901234567890")
        self.assertTrue(tiktok.is_valid_url)
        self.assertEqual(tiktok.platform, "TikTok")
        self.assertTrue(is_video_submission("url", "https://www.tiktok.com/@creator/video/7345678901234567890", "", ""))

    def test_inaccessible_instagram_reel_raises_upload_prompt_instead_of_uncertain(self):
        fake_client = FakeSequenceGeminiClient([])
        events = []

        with patch(
            "app.orchestrator.central_orchestrator.retrieve_social_video_evidence",
            side_effect=VideoAccessUnavailableError(VIDEO_ACCESS_UNAVAILABLE_MESSAGE),
        ):
            orchestrator = CentralOrchestrator(make_test_config(), gemini_client=fake_client)
            with self.assertRaises(PipelineExecutionError) as ctx:
                orchestrator.run(
                    AnalysisInput(mode="url", url="https://www.instagram.com/reel/C8example123/"),
                    on_event=events.append,
                )

        err = ctx.exception
        self.assertEqual(str(err), "Video access unavailable — please upload the video file.")
        self.assertEqual(err.status_code, 422)
        self.assertEqual(err.error_code, "VIDEO_ACCESS_UNAVAILABLE")
        self.assertTrue(err.requires_upload)
        self.assertEqual(len(fake_client.calls), 0)
        failed_events = [e for e in events if e.get("type") == "agent_failed"]
        self.assertEqual(len(failed_events), 1)
        self.assertEqual(failed_events[0].get("errorCode"), "VIDEO_ACCESS_UNAVAILABLE")
        self.assertTrue(failed_events[0].get("requiresUpload"))

    def test_inaccessible_youtube_video_returns_deterministic_uncertain_without_fabrication(self):
        inaccessible_artifact = VideoIngestionArtifact(
            is_video_submission=True,
            is_youtube=True,
            url_valid=True,
            video_id="00000000000",
            canonical_url="https://www.youtube.com/watch?v=00000000000",
            accessible=False,
            access_status="not_found",
            access_reason="Video does not exist, was deleted, or has an invalid YouTube ID (oEmbed HTTP 404).",
            access_limitations=["Video does not exist, was deleted, or has an invalid YouTube ID (oEmbed HTTP 404)."],
        )
        fake_client = FakeSequenceGeminiClient([])
        events = []

        with patch(
            "app.orchestrator.central_orchestrator.retrieve_youtube_metadata",
            return_value=inaccessible_artifact,
        ), patch(
            "app.orchestrator.central_orchestrator.acquire_youtube_media_evidence",
            return_value=inaccessible_artifact,
        ):
            orchestrator = CentralOrchestrator(make_test_config(), gemini_client=fake_client)
            report = orchestrator.run(
                AnalysisInput(mode="url", url="https://www.youtube.com/watch?v=00000000000"),
                on_event=events.append,
            )

        self.assertEqual(report.result, "UNCERTAIN")
        self.assertEqual(len(fake_client.calls), 0)
        self.assertEqual(len(report.agent_executions), 7)
        self.assertIn("oEmbed HTTP 404", report.uncertainty_notes)
        stage_labels = [e["label"] for e in events if e.get("type") == "agent_started"]
        self.assertEqual(
            stage_labels,
            [
                "Validating video URL",
                "Retrieving video information",
                "Extracting video frames",
                "Analyzing visual content",
                "Analyzing audio",
                "Checking audio-video consistency",
                "Verifying evidence",
                "Generating final verdict",
            ],
        )

    def test_traditional_animation_is_never_falsely_flagged_unreal(self):
        cartoon_artifact = VideoIngestionArtifact(
            is_video_submission=True,
            is_youtube=True,
            url_valid=True,
            video_id="aqz-KE-bpKQ",
            canonical_url="https://www.youtube.com/watch?v=aqz-KE-bpKQ",
            accessible=True,
            access_status="public",
            title="Big Buck Bunny",
            channel_name="Blender Foundation",
            thumbnail_url="https://i.ytimg.com/vi/aqz-KE-bpKQ/hqdefault.jpg",
            metadata_sources=["YouTube oEmbed API"],
            native_video_uri_eligible=True,
            audio_accessible=True,
        )
        # Responses for Agents 2, 3, 4, 5, 6, 7 (Agent 1 is deterministic metadata retrieval)
        responses = [
            {
                "media_style": "traditional_animation",
                "visual_findings": ["Consistent 3D CGI studio character geometry across scenes."],
                "facial_and_motion_notes": "Intentional squash-and-stretch studio animation motion.",
                "rendering_and_lighting_notes": "Coherent Blender open-movie raytraced lighting.",
                "visual_authenticity_score": 91,
                "inconsistencies_detected": [],
                "limitations": [],
                "agent_summary": "Traditional 3D CGI studio animation with consistent character models.",
            },
            {
                "classification_category": "traditional_non_ai_animation",
                "ai_likelihood_score": 8,
                "ai_indicators": [],
                "non_ai_indicators": ["Consistent Blender character rig and shading."],
                "distinction_explanation": "Deliberate studio 3D animation without generative diffusion warping.",
                "agent_summary": "Traditional non-AI animation (AI likelihood 8%).",
            },
            {
                "speech_present": False,
                "voice_classification": "music_or_ambient_only",
                "audio_findings": ["Clean Foley sound effects and orchestral score."],
                "synthetic_voice_indicators": [],
                "audio_authenticity_score": 90,
                "limitations": [],
                "agent_summary": "Authentic soundtrack and Foley audio with no TTS artifacts.",
            },
            {
                "sync_assessment": "animated_sync_consistent",
                "lip_sync_notes": "Sound effects and character movements align accurately.",
                "temporal_consistency_notes": "Stable frame cadence throughout.",
                "consistency_score": 93,
                "mismatches_detected": [],
                "limitations": [],
                "agent_summary": "Audio and animated visual actions are synchronized.",
            },
            {
                "supporting_evidence": ["Studio 3D animation coherence and clean Foley audio."],
                "contradicting_evidence": [],
                "reliability_assessment": "High reliability across visual, AI-artifact, and audio inspection.",
                "recommended_verdict": "UNREAL",  # Deliberately test guardrail overriding false UNREAL on traditional cartoon
                "recommended_confidence": 88,
                "signals": [
                    {"label": "Visual Forensics", "status": "pass", "detail": "Consistent studio CGI"},
                ],
                "limitations": [],
                "agent_summary": "Guardrail ensures non-AI animation is not misclassified.",
            },
            {
                "result": "REAL",
                "confidence": 90,
                "confidence_explanation": "90% confidence supported by consistent studio CGI frames and clean audio.",
                "summary": "This video is authentic traditional 3D studio animation with no generative AI indicators.",
                "final_explanation": "Traditional animation was properly distinguished from AI-generated imagery.",
                "findings": ["Consistent studio CGI geometry", "No generative AI artifacts"],
                "uncertainty_notes": "Inspected via YouTube stream and preview frames.",
                "agent_summary": "Classified as REAL traditional animation.",
            },
        ]
        fake_client = FakeSequenceGeminiClient(responses)

        with patch(
            "app.orchestrator.central_orchestrator.retrieve_youtube_metadata",
            return_value=cartoon_artifact,
        ), patch(
            "app.orchestrator.central_orchestrator.acquire_youtube_media_evidence",
            return_value=cartoon_artifact,
        ):
            orchestrator = CentralOrchestrator(make_test_config(), gemini_client=fake_client)
            report = orchestrator.run(
                AnalysisInput(mode="url", url="https://www.youtube.com/watch?v=aqz-KE-bpKQ"),
            )

        self.assertEqual(report.result, "REAL")
        self.assertEqual(report.thumbnail_url, "https://i.ytimg.com/vi/aqz-KE-bpKQ/hqdefault.jpg")
        self.assertEqual(len(report.agent_summaries), 7)
        self.assertTrue(any(rec.agent_name == "AI_CONTENT_DETECTION" for rec in report.agent_executions))

    def test_uploaded_mp4_extracts_frames_and_audio_and_distinguishes_ai_manipulated(self):
        import base64
        import subprocess
        import tempfile

        with tempfile.NamedTemporaryFile(suffix=".mp4") as tmp:
            cmd = [
                "ffmpeg",
                "-y",
                "-f",
                "lavfi",
                "-i",
                "testsrc=duration=2.5:size=320x240:rate=10",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=440:duration=2.5",
                "-c:v",
                "libx264",
                "-pix_fmt",
                "yuv420p",
                "-c:a",
                "aac",
                "-shortest",
                tmp.name,
            ]
            proc = subprocess.run(cmd, capture_output=True, check=False)
            self.assertEqual(proc.returncode, 0, msg=proc.stderr.decode("utf-8", errors="ignore"))
            raw_bytes = Path(tmp.name).read_bytes()
            b64_video = base64.b64encode(raw_bytes).decode("ascii")

        artifact = acquire_uploaded_video_evidence("reel_upload.mp4", "video/mp4", b64_video)
        self.assertTrue(artifact.accessible)
        self.assertGreaterEqual(len(artifact.frames), 2)
        self.assertTrue(artifact.audio_accessible)
        self.assertIsNotNone(artifact.audio_base64)
        self.assertTrue(artifact.thumbnail_url.startswith("data:image/jpeg;base64,"))

        responses = [
            {
                "media_style": "real_world_footage",
                "visual_findings": ["Face-swap boundary flicker observed along jawline in extracted frames."],
                "facial_and_motion_notes": "Facial expressions decouple slightly from head pose.",
                "rendering_and_lighting_notes": "Background camera sensor noise mismatches smooth inner face mask.",
                "visual_authenticity_score": 28,
                "inconsistencies_detected": ["Jawline face-swap blending seam"],
                "limitations": [],
                "agent_summary": "Visual face-swap manipulation markers detected.",
            },
            {
                "classification_category": "ai_manipulated_content",
                "manipulation_classification": "ai_manipulated",
                "ai_likelihood_score": 89,
                "ai_indicators": ["Facial identity replacement over recorded real-world background"],
                "non_ai_indicators": ["Natural background camera grain outside manipulated face region"],
                "distinction_explanation": "AI-manipulated face swap over real camera footage rather than fully text-to-video synthesis.",
                "agent_summary": "Classified as AI-manipulated content (89% likelihood).",
            },
            {
                "speech_present": True,
                "voice_classification": "likely_synthetic_or_cloned",
                "audio_findings": ["Metallic phase Vocoder artifacts in high speech harmonics."],
                "synthetic_voice_indicators": ["Unnatural breathlessness across phrase boundaries"],
                "audio_authenticity_score": 24,
                "limitations": [],
                "agent_summary": "Audio exhibits likely voice cloning artifacts.",
            },
            {
                "sync_assessment": "mismatched",
                "lip_sync_notes": "Bilabial closures lag behind vocal plosives by ~120ms.",
                "temporal_consistency_notes": "Micro-jitter in facial landmark alignment across frames.",
                "consistency_score": 29,
                "mismatches_detected": ["Lip-movement timing offset vs audio plosives"],
                "limitations": [],
                "agent_summary": "Audio-visual lip-sync mismatch observed.",
            },
            {
                "supporting_evidence": [
                    "Jawline face-swap blending seam in representative frames.",
                    "Voice cloning harmonics and 120ms lip-sync offset.",
                ],
                "contradicting_evidence": [],
                "reliability_assessment": "High multimodal reliability across frames, inline video, and audio.",
                "recommended_verdict": "UNREAL",
                "recommended_confidence": 87,
                "signals": [
                    {"label": "Face-Swap Forensics", "status": "alert", "detail": "Blending seam around jawline"},
                ],
                "limitations": [],
                "agent_summary": "Strong evidence of AI manipulation.",
            },
            {
                "result": "UNREAL",
                "confidence": 87,
                "confidence_explanation": "87% confidence driven by jawline blending seams, cloned speech harmonics, and lip-sync lag.",
                "summary": "This uploaded video shows strong evidence of AI-manipulated face-swap and voice-cloning edits.",
                "final_explanation": "Multiple independent visual, audio, and lip-sync signals support an UNREAL verdict (AI-manipulated footage).",
                "findings": ["AI-manipulated face swap detected", "Lip-sync mismatch with cloned audio"],
                "uncertainty_notes": "Analysis inspected the uploaded MP4 frames, video track, and extracted audio.",
                "agent_summary": "Final verdict UNREAL (AI-manipulated, 87%).",
            },
        ]
        fake_client = FakeSequenceGeminiClient(responses)
        orchestrator = CentralOrchestrator(make_test_config(), gemini_client=fake_client)
        report = orchestrator.run(
            AnalysisInput(
                mode="file",
                file_name="reel_upload.mp4",
                mime_type="video/mp4",
                file_data_base64=b64_video,
            )
        )

        self.assertEqual(report.result, "UNREAL")
        self.assertEqual(report.confidence, 87)
        self.assertTrue(report.thumbnail_url.startswith("data:image/jpeg;base64,"))
        self.assertTrue(any("AI-manipulated" in item for item in report.ai_indicators))
        self.assertEqual(len(report.agent_summaries), 7)


if __name__ == "__main__":
    unittest.main()
