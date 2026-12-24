from __future__ import annotations

import logging
import time
from typing import Any, Callable, Dict, List, Optional

from app.agents.ai_content_detection import AiContentDetectionAgent, AiContentDetectionInput
from app.agents.audio_analysis import AudioAnalysisAgent, AudioAnalysisInput
from app.agents.audio_video_consistency import (
    AudioVideoConsistencyAgent,
    AudioVideoConsistencyInput,
)
from app.agents.base_agent import AgentExecutionException
from app.agents.bias_context import BiasAndContextAgent, BiasContextInput
from app.agents.claim_extraction import ClaimExtractionAgent
from app.agents.cross_verification import CrossVerificationAgent, CrossVerificationInput
from app.agents.evidence_research import EvidenceResearchAgent, EvidenceResearchInput
from app.agents.evidence_verification import (
    EvidenceVerificationAgent,
    EvidenceVerificationInput,
)
from app.agents.final_verdict import (
    FinalVerdictAgent,
    FinalVerdictInput,
    VideoFinalVerdictInput,
)
from app.agents.reasoning import ReasoningAgent, ReasoningInput
from app.agents.source_verification import SourceVerificationAgent, SourceVerificationInput
from app.agents.video_information import VideoInformationAgent, VideoInformationInput
from app.agents.visual_analysis import VisualAnalysisAgent, VisualAnalysisInput
from app.config import OrchestratorConfig
from app.schemas.agent_schemas import (
    AgentExecutionRecord,
    AnalysisInput,
    VerificationReportOutput,
)
from app.services.gemini_client import GeminiResponse, GeminiRestClient
from app.services.video_ingestion import (
    VideoAccessUnavailableError,
    VideoIngestionArtifact,
    acquire_uploaded_video_evidence,
    acquire_youtube_media_evidence,
    is_video_submission,
    parse_youtube_url,
    retrieve_social_video_evidence,
    retrieve_youtube_metadata,
)

logger = logging.getLogger("yali.orchestrator")


class _ModelScopedClient:
    """Routes fast structured extraction/classification stages to fast_model while preserving 429 fallbacks."""

    def __init__(self, base_client: Any, preferred_model: str):
        self._base = base_client
        self._preferred_model = preferred_model

    def generate(self, **kwargs: Any) -> GeminiResponse:
        if hasattr(self._base, "_invoke_model"):
            kwargs.setdefault("model_override", self._preferred_model)
        return self._base.generate(**kwargs)


class PipelineExecutionError(RuntimeError):
    def __init__(
        self,
        message: str,
        executions: List[AgentExecutionRecord],
        status_code: int = 502,
        error_code: str = "",
        requires_upload: bool = False,
        error_detail: str = "",
    ):
        super().__init__(message)
        self.executions = executions
        self.status_code = status_code
        self.error_code = error_code
        self.requires_upload = requires_upload
        self.error_detail = error_detail


class CentralOrchestrator:
    """Central coordinator orchestrating 7 specialized agents for either video forensics (8 UI stages) or claim verification."""

    def __init__(self, config: OrchestratorConfig, gemini_client: Any = None):
        self.config = config
        self.gemini_client = gemini_client or GeminiRestClient(
            api_key=config.gemini_api_key,
            model=config.gemini_model,
            timeout_seconds=config.agent_timeout_seconds,
            fallback_models=config.gemini_fallback_models,
        )
        fast_client = (
            gemini_client
            if gemini_client is not None
            else _ModelScopedClient(self.gemini_client, config.gemini_fast_model)
        )
        retry = config.agent_max_retries
        backoff = config.retry_backoff_seconds

        # Non-video claim & image verification agents
        self.claim_agent = ClaimExtractionAgent(fast_client, retry, backoff)
        self.evidence_agent = EvidenceResearchAgent(fast_client, retry, backoff)
        self.source_agent = SourceVerificationAgent(fast_client, retry, backoff)
        self.cross_agent = CrossVerificationAgent(fast_client, retry, backoff)
        self.bias_agent = BiasAndContextAgent(fast_client, retry, backoff)
        self.reasoning_agent = ReasoningAgent(fast_client, retry, backoff)

        # Video authenticity forensics agents (7 specialized agents)
        self.video_info_agent = VideoInformationAgent(fast_client, retry, backoff)
        self.visual_agent = VisualAnalysisAgent(fast_client, retry, backoff)
        self.ai_detection_agent = AiContentDetectionAgent(fast_client, retry, backoff)
        self.audio_agent = AudioAnalysisAgent(fast_client, retry, backoff)
        self.av_consistency_agent = AudioVideoConsistencyAgent(fast_client, retry, backoff)
        self.evidence_verification_agent = EvidenceVerificationAgent(fast_client, retry, backoff)

        # Shared Agent 7
        self.verdict_agent = FinalVerdictAgent(self.gemini_client, retry, backoff)

    def _pace(self) -> None:
        if self.config.inter_agent_delay_seconds > 0:
            time.sleep(self.config.inter_agent_delay_seconds)

    @staticmethod
    def _emit(on_event: Optional[Callable[[Dict[str, Any]], None]], event: Dict[str, Any]) -> None:
        if on_event is not None:
            on_event(event)

    def _run_video_pipeline(
        self,
        submission: AnalysisInput,
        on_event: Optional[Callable[[Dict[str, Any]], None]] = None,
    ) -> VerificationReportOutput:
        executions: List[AgentExecutionRecord] = []
        current_stage = 1
        current_agent = "VIDEO_INFORMATION"

        try:
            # Stage 1: Validating video URL
            t0 = time.monotonic()
            self._emit(on_event, {
                "type": "agent_started",
                "pipelineType": "video",
                "stageNumber": 1,
                "stageTotal": 8,
                "agentName": "VALIDATING_URL",
                "executionOrder": 1,
                "label": "Validating video URL",
                "detail": "Checking URL structure, platform identifier, and media format...",
            })
            if submission.mode == "url":
                validation = parse_youtube_url(submission.url)
                url_summary = (
                    f"Validated YouTube ID {validation.video_id}"
                    if validation.is_youtube and validation.is_valid_url
                    else (
                        f"Validated external video URL ({submission.url[:48]})"
                        if validation.is_valid_url
                        else f"URL validation flagged issue: {validation.error_reason}"
                    )
                )
            else:
                validation = None
                url_summary = f"Validated uploaded video file ({submission.file_name or 'media'})"

            self._emit(on_event, {
                "type": "agent_completed",
                "pipelineType": "video",
                "stageNumber": 1,
                "stageTotal": 8,
                "agentName": "VALIDATING_URL",
                "executionOrder": 1,
                "status": "OK",
                "latencyMs": max(1, int((time.monotonic() - t0) * 1000)),
                "summary": url_summary,
            })

            # Stage 2: Retrieving video information (Agent 1)
            current_stage = 2
            current_agent = "VIDEO_INFORMATION"
            platform_label = validation.platform if validation and validation.platform else "video"
            self._emit(on_event, {
                "type": "agent_started",
                "pipelineType": "video",
                "stageNumber": 2,
                "stageTotal": 8,
                "agentName": "VIDEO_INFORMATION",
                "executionOrder": 2,
                "label": "Retrieving video information",
                "detail": f"Checking authorized {platform_label} media access and availability...",
            })
            if validation is not None and validation.is_youtube:
                artifact = retrieve_youtube_metadata(validation)
            elif validation is not None:
                artifact = retrieve_social_video_evidence(validation)
            else:
                artifact = acquire_uploaded_video_evidence(
                    submission.file_name,
                    submission.mime_type,
                    submission.file_data_base64,
                )

            video_info, rec1 = self.video_info_agent.execute(
                VideoInformationInput(submission=submission, preloaded_artifact=artifact)
            )
            executions.append(rec1)
            self._emit(on_event, {
                "type": "agent_completed",
                "pipelineType": "video",
                "stageNumber": 2,
                "stageTotal": 8,
                "agentName": "VIDEO_INFORMATION",
                "executionOrder": 2,
                "status": rec1.status,
                "latencyMs": rec1.latency_ms,
                "summary": video_info.agent_summary,
                "thumbnailUrl": video_info.thumbnail_url if not (video_info.thumbnail_url or "").startswith("data:") else "",
                "videoTitle": video_info.title,
            })
            self._pace()

            # Stage 3: Extracting video frames
            current_stage = 3
            t3 = time.monotonic()
            self._emit(on_event, {
                "type": "agent_started",
                "pipelineType": "video",
                "stageNumber": 3,
                "stageTotal": 8,
                "agentName": "EXTRACTING_FRAMES",
                "executionOrder": 3,
                "label": "Extracting video frames",
                "detail": "Acquiring representative video frames and preparing accessible stream tracks...",
            })
            if artifact.is_youtube:
                artifact = acquire_youtube_media_evidence(artifact)

            frames_summary = (
                f"Prepared {len(artifact.frames)} representative frame(s)"
                + (" + direct YouTube stream inspection" if artifact.native_video_uri_eligible else "")
                + (" + audio track" if artifact.audio_accessible else "")
                if artifact.accessible
                else f"Frame extraction halted: {artifact.access_reason or 'Video inaccessible'}"
            )
            self._emit(on_event, {
                "type": "agent_completed",
                "pipelineType": "video",
                "stageNumber": 3,
                "stageTotal": 8,
                "agentName": "EXTRACTING_FRAMES",
                "executionOrder": 3,
                "status": "OK" if artifact.accessible else "FAILED",
                "latencyMs": max(1, int((time.monotonic() - t3) * 1000)),
                "summary": frames_summary,
            })

            # Stage 4: Analyzing visual content (Agent 2 Visual Analysis + Agent 3 AI-Generated Content Detection)
            current_stage = 4
            current_agent = "VISUAL_ANALYSIS"
            self._emit(on_event, {
                "type": "agent_started",
                "pipelineType": "video",
                "stageNumber": 4,
                "stageTotal": 8,
                "agentName": "VISUAL_ANALYSIS",
                "executionOrder": 4,
                "label": "Analyzing visual content",
                "detail": "Running Visual Analysis Agent & AI-Generated Content Detection Agent...",
            })
            visual, rec2 = self.visual_agent.execute(
                VisualAnalysisInput(submission=submission, video_info=video_info, artifact=artifact)
            )
            executions.append(rec2)
            self._pace()

            current_agent = "AI_CONTENT_DETECTION"
            ai_detection, rec3 = self.ai_detection_agent.execute(
                AiContentDetectionInput(
                    submission=submission,
                    video_info=video_info,
                    visual=visual,
                    artifact=artifact,
                )
            )
            executions.append(rec3)
            self._emit(on_event, {
                "type": "agent_completed",
                "pipelineType": "video",
                "stageNumber": 4,
                "stageTotal": 8,
                "agentName": "VISUAL_ANALYSIS",
                "executionOrder": 4,
                "status": rec3.status,
                "latencyMs": rec2.latency_ms + rec3.latency_ms,
                "summary": f"{visual.agent_summary} {ai_detection.agent_summary}".strip(),
            })
            self._pace()

            # Stage 5: Analyzing audio (Agent 4)
            current_stage = 5
            current_agent = "AUDIO_ANALYSIS"
            self._emit(on_event, {
                "type": "agent_started",
                "pipelineType": "video",
                "stageNumber": 5,
                "stageTotal": 8,
                "agentName": "AUDIO_ANALYSIS",
                "executionOrder": 5,
                "label": "Analyzing audio",
                "detail": "Inspecting speech acoustics, cadence, and synthetic voice indicators...",
            })
            audio, rec4 = self.audio_agent.execute(
                AudioAnalysisInput(submission=submission, video_info=video_info, artifact=artifact)
            )
            executions.append(rec4)
            self._emit(on_event, {
                "type": "agent_completed",
                "pipelineType": "video",
                "stageNumber": 5,
                "stageTotal": 8,
                "agentName": "AUDIO_ANALYSIS",
                "executionOrder": 5,
                "status": rec4.status,
                "latencyMs": rec4.latency_ms,
                "summary": audio.agent_summary,
            })
            self._pace()

            # Stage 6: Checking audio-video consistency (Agent 5)
            current_stage = 6
            current_agent = "AUDIO_VIDEO_CONSISTENCY"
            self._emit(on_event, {
                "type": "agent_started",
                "pipelineType": "video",
                "stageNumber": 6,
                "stageTotal": 8,
                "agentName": "AUDIO_VIDEO_CONSISTENCY",
                "executionOrder": 6,
                "label": "Checking audio-video consistency",
                "detail": "Evaluating lip-movement alignment and cross-frame temporal consistency...",
            })
            av_consistency, rec5 = self.av_consistency_agent.execute(
                AudioVideoConsistencyInput(
                    submission=submission,
                    visual=visual,
                    audio=audio,
                    artifact=artifact,
                )
            )
            executions.append(rec5)
            self._emit(on_event, {
                "type": "agent_completed",
                "pipelineType": "video",
                "stageNumber": 6,
                "stageTotal": 8,
                "agentName": "AUDIO_VIDEO_CONSISTENCY",
                "executionOrder": 6,
                "status": rec5.status,
                "latencyMs": rec5.latency_ms,
                "summary": av_consistency.agent_summary,
            })
            self._pace()

            # Stage 7: Verifying evidence (Agent 6)
            current_stage = 7
            current_agent = "EVIDENCE_VERIFICATION"
            self._emit(on_event, {
                "type": "agent_started",
                "pipelineType": "video",
                "stageNumber": 7,
                "stageTotal": 8,
                "agentName": "EVIDENCE_VERIFICATION",
                "executionOrder": 7,
                "label": "Verifying evidence",
                "detail": "Weighing supporting vs contradicting signals across all forensic agents...",
            })
            ev_verify, rec6 = self.evidence_verification_agent.execute(
                EvidenceVerificationInput(
                    video_info=video_info,
                    visual=visual,
                    ai_detection=ai_detection,
                    audio=audio,
                    av_consistency=av_consistency,
                    access_limitations=artifact.access_limitations,
                )
            )
            executions.append(rec6)
            self._emit(on_event, {
                "type": "agent_completed",
                "pipelineType": "video",
                "stageNumber": 7,
                "stageTotal": 8,
                "agentName": "EVIDENCE_VERIFICATION",
                "executionOrder": 7,
                "status": rec6.status,
                "latencyMs": rec6.latency_ms,
                "summary": ev_verify.agent_summary,
            })
            self._pace()

            # Stage 8: Generating final verdict (Agent 7)
            current_stage = 8
            current_agent = "FINAL_VERDICT"
            self._emit(on_event, {
                "type": "agent_started",
                "pipelineType": "video",
                "stageNumber": 8,
                "stageTotal": 8,
                "agentName": "FINAL_VERDICT",
                "executionOrder": 8,
                "label": "Generating final verdict",
                "detail": "Compiling calibrated verdict (REAL / UNREAL / UNCERTAIN), explanation, and limitations...",
            })
            final_report, rec7 = self.verdict_agent.execute(
                VideoFinalVerdictInput(
                    submission=submission,
                    artifact=artifact,
                    video_info=video_info,
                    visual=visual,
                    ai_detection=ai_detection,
                    audio=audio,
                    av_consistency=av_consistency,
                    evidence_verification=ev_verify,
                )
            )
            executions.append(rec7)
            self._emit(on_event, {
                "type": "agent_completed",
                "pipelineType": "video",
                "stageNumber": 8,
                "stageTotal": 8,
                "agentName": "FINAL_VERDICT",
                "executionOrder": 8,
                "status": rec7.status,
                "latencyMs": rec7.latency_ms,
                "summary": f"Verdict: {final_report.result} ({final_report.confidence}% confidence)",
            })

            final_report.agent_executions = executions
            logger.info(
                "Video pipeline completed all 7 agents across 8 stages: verdict=%s confidence=%d",
                final_report.result,
                final_report.confidence,
            )
            return final_report

        except VideoAccessUnavailableError as exc:
            self._emit(on_event, {
                "type": "agent_failed",
                "pipelineType": "video",
                "stageNumber": current_stage,
                "stageTotal": 8,
                "agentName": current_agent,
                "executionOrder": current_stage,
                "error": str(exc),
                "errorDetail": exc.detail,
                "errorCode": exc.error_code,
                "requiresUpload": True,
            })
            raise PipelineExecutionError(
                str(exc),
                executions=executions,
                status_code=exc.status_code,
                error_code=exc.error_code,
                requires_upload=True,
                error_detail=exc.detail,
            ) from exc
        except AgentExecutionException as exc:
            executions.append(exc.record)
            self._emit(on_event, {
                "type": "agent_failed",
                "pipelineType": "video",
                "stageNumber": current_stage,
                "stageTotal": 8,
                "agentName": current_agent,
                "executionOrder": current_stage,
                "error": exc.record.error_message or str(exc),
            })
            status_code = getattr(exc.__cause__, "status_code", 502)
            raise PipelineExecutionError(str(exc), executions=executions, status_code=status_code) from exc

    def run(
        self,
        submission: AnalysisInput,
        on_event: Optional[Callable[[Dict[str, Any]], None]] = None,
    ) -> VerificationReportOutput:
        if submission.model_name:
            self.gemini_client.model = submission.model_name

        if is_video_submission(
            submission.mode,
            submission.url,
            submission.mime_type,
            submission.file_name,
        ):
            return self._run_video_pipeline(submission, on_event=on_event)

        executions: List[AgentExecutionRecord] = []
        try:
            self._emit(on_event, {
                "type": "agent_started",
                "pipelineType": "claim",
                "stageNumber": 1,
                "stageTotal": 7,
                "agentName": "CLAIM_EXTRACTION",
                "executionOrder": 1,
                "label": "Claim Extraction Agent",
                "detail": "Parsing core claims, entities, and forensic verification questions...",
            })
            claims, rec1 = self.claim_agent.execute(submission)
            executions.append(rec1)
            self._emit(on_event, {
                "type": "agent_completed",
                "pipelineType": "claim",
                "stageNumber": 1,
                "stageTotal": 7,
                "agentName": "CLAIM_EXTRACTION",
                "executionOrder": 1,
                "status": rec1.status,
                "latencyMs": rec1.latency_ms,
                "summary": f"Extracted {len(claims.sub_claims)} claim(s) ({claims.media_type})",
            })
            self._pace()

            self._emit(on_event, {
                "type": "agent_started",
                "pipelineType": "claim",
                "stageNumber": 2,
                "stageTotal": 7,
                "agentName": "EVIDENCE_RESEARCH",
                "executionOrder": 2,
                "label": "Evidence Research Agent",
                "detail": "Searching grounded reporting and context signals...",
            })
            research, rec2 = self.evidence_agent.execute(
                EvidenceResearchInput(submission=submission, extracted_claims=claims)
            )
            executions.append(rec2)
            self._emit(on_event, {
                "type": "agent_completed",
                "pipelineType": "claim",
                "stageNumber": 2,
                "stageTotal": 7,
                "agentName": "EVIDENCE_RESEARCH",
                "executionOrder": 2,
                "status": rec2.status,
                "latencyMs": rec2.latency_ms,
                "summary": f"Gathered {len(research.evidence_items)} grounded item(s), {len(research.evidence_gaps)} gap(s)",
            })
            self._pace()

            self._emit(on_event, {
                "type": "agent_started",
                "pipelineType": "claim",
                "stageNumber": 3,
                "stageTotal": 7,
                "agentName": "SOURCE_VERIFICATION",
                "executionOrder": 3,
                "label": "Source Verification Agent",
                "detail": "Auditing source domains, credibility tiers, and provenance...",
            })
            sources, rec3 = self.source_agent.execute(
                SourceVerificationInput(
                    submitted_url=submission.url,
                    claims=claims,
                    research=research,
                )
            )
            executions.append(rec3)
            self._emit(on_event, {
                "type": "agent_completed",
                "pipelineType": "claim",
                "stageNumber": 3,
                "stageTotal": 7,
                "agentName": "SOURCE_VERIFICATION",
                "executionOrder": 3,
                "status": rec3.status,
                "latencyMs": rec3.latency_ms,
                "summary": f"Verified {len(sources.verified_sources)} source reference(s)",
            })
            self._pace()

            self._emit(on_event, {
                "type": "agent_started",
                "pipelineType": "claim",
                "stageNumber": 4,
                "stageTotal": 7,
                "agentName": "CROSS_VERIFICATION",
                "executionOrder": 4,
                "label": "Cross-Verification Agent",
                "detail": "Cross-checking claims against verified corroborating & conflicting evidence...",
            })
            cross_check, rec4 = self.cross_agent.execute(
                CrossVerificationInput(
                    claims=claims,
                    research=research,
                    sources=sources,
                )
            )
            executions.append(rec4)
            self._emit(on_event, {
                "type": "agent_completed",
                "pipelineType": "claim",
                "stageNumber": 4,
                "stageTotal": 7,
                "agentName": "CROSS_VERIFICATION",
                "executionOrder": 4,
                "status": rec4.status,
                "latencyMs": rec4.latency_ms,
                "summary": f"Consistency score {cross_check.consistency_score}% ({len(cross_check.corroborated_points)} corroborated)",
            })
            self._pace()

            self._emit(on_event, {
                "type": "agent_started",
                "pipelineType": "claim",
                "stageNumber": 5,
                "stageTotal": 7,
                "agentName": "BIAS_AND_CONTEXT",
                "executionOrder": 5,
                "label": "Bias & Context Agent",
                "detail": "Inspecting framing bias, omission, and manipulation indicators...",
            })
            bias_ctx, rec5 = self.bias_agent.execute(
                BiasContextInput(
                    submission=submission,
                    claims=claims,
                    cross_check=cross_check,
                )
            )
            executions.append(rec5)
            self._emit(on_event, {
                "type": "agent_completed",
                "pipelineType": "claim",
                "stageNumber": 5,
                "stageTotal": 7,
                "agentName": "BIAS_AND_CONTEXT",
                "executionOrder": 5,
                "status": rec5.status,
                "latencyMs": rec5.latency_ms,
                "summary": f"Context risk: {bias_ctx.context_risk_level}",
            })
            self._pace()

            self._emit(on_event, {
                "type": "agent_started",
                "pipelineType": "claim",
                "stageNumber": 6,
                "stageTotal": 7,
                "agentName": "REASONING",
                "executionOrder": 6,
                "label": "Reasoning Agent",
                "detail": "Synthesizing forensic signals, arguments, and uncertainty bounds...",
            })
            reasoning, rec6 = self.reasoning_agent.execute(
                ReasoningInput(
                    claims=claims,
                    sources=sources,
                    cross_check=cross_check,
                    bias_context=bias_ctx,
                )
            )
            executions.append(rec6)
            self._emit(on_event, {
                "type": "agent_completed",
                "pipelineType": "claim",
                "stageNumber": 6,
                "stageTotal": 7,
                "agentName": "REASONING",
                "executionOrder": 6,
                "status": rec6.status,
                "latencyMs": rec6.latency_ms,
                "summary": f"Synthesized {len(reasoning.signals)} forensic signal(s)",
            })
            self._pace()

            self._emit(on_event, {
                "type": "agent_started",
                "pipelineType": "claim",
                "stageNumber": 7,
                "stageTotal": 7,
                "agentName": "FINAL_VERDICT",
                "executionOrder": 7,
                "label": "Final Verdict Agent",
                "detail": "Compiling calibrated verdict, findings, and evidence report...",
            })
            final_report, rec7 = self.verdict_agent.execute(
                FinalVerdictInput(
                    submission=submission,
                    claims=claims,
                    sources=sources,
                    cross_check=cross_check,
                    bias_context=bias_ctx,
                    reasoning=reasoning,
                )
            )
            executions.append(rec7)
            self._emit(on_event, {
                "type": "agent_completed",
                "pipelineType": "claim",
                "stageNumber": 7,
                "stageTotal": 7,
                "agentName": "FINAL_VERDICT",
                "executionOrder": 7,
                "status": rec7.status,
                "latencyMs": rec7.latency_ms,
                "summary": f"Verdict: {final_report.result} ({final_report.confidence}%)",
            })

            final_report.agent_executions = executions
            logger.info(
                "CentralOrchestrator finished all 7 agents: verdict=%s confidence=%d",
                final_report.result,
                final_report.confidence,
            )
            return final_report

        except AgentExecutionException as exc:
            executions.append(exc.record)
            self._emit(on_event, {
                "type": "agent_failed",
                "agentName": exc.record.agent_name,
                "executionOrder": exc.record.sequence_order,
                "error": exc.record.error_message or str(exc),
            })
            status_code = getattr(exc.__cause__, "status_code", 502)
            raise PipelineExecutionError(str(exc), executions=executions, status_code=status_code) from exc
