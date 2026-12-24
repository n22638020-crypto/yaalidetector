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
    _extract_public_video_stream_urls,
    _normalize_cloud_video_url,
    acquire_uploaded_video_evidence,
    is_video_submission,
    parse_youtube_url,
    retrieve_social_video_evidence,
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
        self.assertEqual(reel.canonical_url, "https://www.instagram.com/reel/C8example123/")
        self.assertTrue(is_video_submission("url", "https://www.instagram.com/reel/C8example123/", "", ""))

        bare_reel = parse_youtube_url("instagram.com/reels/C8bare456/")
        self.assertTrue(bare_reel.is_valid_url)
        self.assertEqual(bare_reel.platform, "Instagram")
        self.assertEqual(bare_reel.video_id, "C8bare456")
        self.assertEqual(bare_reel.canonical_url, "https://www.instagram.com/reel/C8bare456/")
        self.assertTrue(is_video_submission("url", "instagram.com/reels/C8bare456/", "", ""))

        share_reel = parse_youtube_url("https://www.instagram.com/share/reel/BAL123xyz/")
        self.assertTrue(share_reel.is_valid_url)
        self.assertEqual(share_reel.platform, "Instagram")
        self.assertEqual(share_reel.video_id, "BAL123xyz")

        tiktok = parse_youtube_url("https://www.tiktok.com/@creator/video/7345678901234567890")
        self.assertTrue(tiktok.is_valid_url)
        self.assertEqual(tiktok.platform, "TikTok")
        self.assertTrue(is_video_submission("url", "https://www.tiktok.com/@creator/video/7345678901234567890", "", ""))

        universal_cases = [
            ("https://vimeo.com/123456789", "Vimeo"),
            ("m.vimeo.com/123456789", "Vimeo"),
            ("reels.instagram.com/reel/Abc123/", "Instagram"),
            ("fb.com/reel/123456789", "Facebook"),
            ("ig.me/reel/123456789", "Instagram"),
            ("in.pinterest.com/pin/123456789/", "Pinterest"),
            ("app.loom.com/share/abcdef1234", "Loom"),
            ("Check this reel https://www.instagram.com/reel/C8share99/", "Instagram"),
            ("https://www.snapchat.com/spotlight/W7_EDlXWTBiXAEEniNoMPwAAY", "Snapchat"),
            ("https://clips.twitch.tv/FunClipExample", "Twitch"),
            ("streamable.com/abc123", "Streamable"),
            ("https://www.linkedin.com/posts/user_video-activity-123456", "LinkedIn"),
            ("https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWx/view", "Google Drive"),
            ("https://www.dropbox.com/s/abcdef123456/demo.mp4?dl=0", "Dropbox"),
            ("cdn.example.com/media/clip.mp4", "Direct Video"),
            ("cdn.example.com/live/master.m3u8", "Direct Video"),
            ("https://cdn.example.com/video.webm", "Direct Video"),
        ]
        for raw_url, expected_platform in universal_cases:
            parsed = parse_youtube_url(raw_url)
            self.assertTrue(parsed.is_valid_url, f"Should be valid: {raw_url}")
            self.assertEqual(parsed.platform, expected_platform, f"Unexpected platform for {raw_url}")
            self.assertTrue(is_video_submission("url", raw_url, "", ""), f"Should route to video: {raw_url}")

    def test_cloud_video_url_normalization(self):
        self.assertEqual(
            _normalize_cloud_video_url("https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWx/view?usp=sharing"),
            "https://drive.google.com/uc?export=download&id=1AbCdEfGhIjKlMnOpQrStUvWx",
        )
        self.assertEqual(
            _normalize_cloud_video_url("https://drive.google.com/open?id=1AbCdEfGhIjKlMnOpQrStUvWx"),
            "https://drive.google.com/uc?export=download&id=1AbCdEfGhIjKlMnOpQrStUvWx",
        )
        dropbox_norm = _normalize_cloud_video_url("https://www.dropbox.com/s/abcdef123456/demo.mp4?dl=0")
        self.assertIn("dl=1", dropbox_norm)
        self.assertNotIn("dl=0", dropbox_norm)

    def test_extract_public_video_stream_urls_from_escaped_json_and_html5(self):
        sample_html = r'''
        <html>
          <head>
            <meta property="og:image" content="https://cdn.example.com/poster.jpg" />
            <meta property="og:video:secure_url" content="https://cdn.example.com/embed/player.html" />
          </head>
          <body>
            <video src="/media/relative_clip.mp4"></video>
            <video><source src="https://cdn.example.com/live/stream.m3u8" type="application/x-mpegURL" /></video>
            <script>
              const ig = "{\"video_url\":\"https:\\/\\/scontent.cdninstagram.com\\/v\\/t50.mp4?a=1\\u0026b=2\"}";
              const fb = {"browser_native_hd_url":"https:\/\/video.fbcdn.net\/v\/hd_clip.mp4?oh=abc\u0026oe=123"};
              const rd = {"fallback_url": "https://v.redd.it/sample/DASH_720.mp4?source=fallback"};
              const bad = {"video_url": "https://cdn.example.com/thumb.png"};
            </script>
          </body>
        </html>
        '''
        urls = _extract_public_video_stream_urls(sample_html, base_url="https://example.org/watch/123")
        self.assertIn("https://example.org/media/relative_clip.mp4", urls)
        self.assertIn("https://cdn.example.com/live/stream.m3u8", urls)
        self.assertIn("https://scontent.cdninstagram.com/v/t50.mp4?a=1&b=2", urls)
        self.assertIn("https://video.fbcdn.net/v/hd_clip.mp4?oh=abc&oe=123", urls)
        self.assertIn("https://v.redd.it/sample/DASH_720.mp4?source=fallback", urls)
        self.assertTrue(all(not u.endswith((".html", ".jpg", ".png")) for u in urls))

    def test_retrieve_social_video_evidence_raises_honestly_when_no_stream_exposed(self):
        parsed = parse_youtube_url("https://www.instagram.com/reel/C8restricted123/")
        with patch("app.services.video_ingestion._is_safe_public_url", return_value=True), patch(
            "app.services.video_ingestion._http_get_bytes",
            return_value=(200, b"<html><head><title>Login &bull; Instagram</title></head></html>", "text/html"),
        ), patch(
            "app.services.video_ingestion._fetch_public_oembed",
            return_value={},
        ):
            with self.assertRaises(VideoAccessUnavailableError) as ctx:
                retrieve_social_video_evidence(parsed)
        self.assertEqual(str(ctx.exception), VIDEO_ACCESS_UNAVAILABLE_MESSAGE)
        self.assertEqual(ctx.exception.error_code, "VIDEO_ACCESS_UNAVAILABLE")
        self.assertTrue(ctx.exception.requires_upload)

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
        self.assertIsNotNone(artifact.frames[0].timestamp_seconds)
        self.assertTrue(artifact.frames[0].timestamp_label)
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
                "frame_assessments": [
                    {
                        "frame_index": 1,
                        "status": "authentic",
                        "region": "background",
                        "observation": "Camera grain and background geometry appear consistent.",
                    },
                    {
                        "frame_index": 2,
                        "status": "synthetic",
                        "region": "face",
                        "observation": "Visible blending seam along jawline boundary.",
                    },
                    {
                        "frame_index": 99,
                        "status": "synthetic",
                        "region": "invalid",
                        "observation": "Out-of-bounds index must be discarded.",
                    },
                ],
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

        contract = report.to_contract_dict()
        self.assertIn("extractedFrames", contract)
        self.assertEqual(len(contract["extractedFrames"]), len(artifact.frames))
        self.assertEqual(contract["extractedFrames"][0]["status"], "authentic")
        self.assertEqual(contract["extractedFrames"][1]["status"], "synthetic")
        self.assertEqual(contract["extractedFrames"][1]["region"], "face")
        self.assertEqual(contract["extractedFrames"][1]["timestampLabel"], artifact.frames[1].timestamp_label)
        self.assertTrue(all(f["frameIndex"] != 99 for f in contract["extractedFrames"]))
        if len(contract["extractedFrames"]) >= 3:
            self.assertEqual(contract["extractedFrames"][2]["status"], "inspected")

        self.assertIn("forensicDetails", contract)
        self.assertEqual(contract["forensicDetails"]["aiDetection"]["manipulationClassification"], "ai_manipulated")
        self.assertIn("lipSyncNotes", contract["forensicDetails"]["avConsistency"])
        self.assertIn("voiceClassification", contract["forensicDetails"]["audio"])
        self.assertIn("facialAndMotionNotes", contract["forensicDetails"]["visual"])


if __name__ == "__main__":
    unittest.main()
