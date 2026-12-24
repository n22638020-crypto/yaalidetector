from __future__ import annotations

import json
import re
from dataclasses import asdict, dataclass, field
from typing import Any, Dict, List, Optional
from urllib.parse import urlparse

VALID_MODES = {"url", "file", "claim"}
VALID_MEDIA_TYPES = {"Video", "Image", "Audio", "Text"}
VALID_VIDEO_VERDICTS = {"REAL", "UNREAL", "UNCERTAIN"}
VALID_VERDICTS = {"REAL", "UNREAL", "UNCERTAIN", "Likely False", "Manipulated", "Likely Real", "Uncertain"}
VALID_SIGNAL_STATUSES = {"pass", "warning", "alert"}


@dataclass
class AnalysisInput:
    mode: str = "url"
    url: str = ""
    claim: str = ""
    file_name: str = ""
    mime_type: str = ""
    file_data_base64: str = ""
    tool_focus: str = "Media Verification & Deepfake Detection"
    model_name: str = ""

    @classmethod
    def from_dict(cls, raw: Dict[str, Any]) -> "AnalysisInput":
        mode = str(raw.get("mode") or "url").strip().lower()
        if mode not in VALID_MODES:
            mode = "url"
        return cls(
            mode=mode,
            url=str(raw.get("url") or "").strip(),
            claim=str(raw.get("claim") or "").strip(),
            file_name=str(raw.get("fileName") or raw.get("file_name") or "").strip(),
            mime_type=str(raw.get("mimeType") or raw.get("mime_type") or "").strip(),
            file_data_base64=str(raw.get("fileDataBase64") or raw.get("file_data_base64") or "").strip(),
            tool_focus=str(raw.get("toolFocus") or raw.get("tool_focus") or "Media Verification & Deepfake Detection").strip(),
            model_name=str(raw.get("modelName") or raw.get("model_name") or "").strip(),
        )


@dataclass
class ClaimExtractionOutput:
    primary_claim: str
    sub_claims: List[str]
    entities: List[str]
    media_type: str
    verification_questions: List[str]

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


@dataclass
class GroundedEvidenceItem:
    title: str
    url: str
    snippet: str
    source_type: str = "Web Grounding"

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


@dataclass
class EvidenceResearchOutput:
    evidence_items: List[GroundedEvidenceItem]
    grounding_queries: List[str]
    evidence_gaps: List[str]
    grounding_available: bool

    def to_dict(self) -> Dict[str, Any]:
        return {
            "evidence_items": [item.to_dict() for item in self.evidence_items],
            "grounding_queries": self.grounding_queries,
            "evidence_gaps": self.evidence_gaps,
            "grounding_available": self.grounding_available,
        }


@dataclass
class VerifiedSourceRecord:
    title: str
    url: str
    reliability: str
    domain: str
    assessment: str

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


@dataclass
class SourceVerificationOutput:
    verified_sources: List[VerifiedSourceRecord]
    rejected_ungrounded_count: int
    provenance_summary: str

    def to_dict(self) -> Dict[str, Any]:
        return {
            "verified_sources": [item.to_dict() for item in self.verified_sources],
            "rejected_ungrounded_count": self.rejected_ungrounded_count,
            "provenance_summary": self.provenance_summary,
        }


@dataclass
class CrossVerificationOutput:
    corroborated_points: List[str]
    contradicted_points: List[str]
    unresolved_points: List[str]
    consistency_score: int

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


@dataclass
class BiasAndContextOutput:
    framing_assessment: str
    manipulation_indicators: List[str]
    missing_context: List[str]
    context_risk_level: str

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


@dataclass
class ReasoningOutput:
    structured_arguments: List[str]
    signals: List[Dict[str, str]]
    uncertainty_factors: List[str]
    recommended_verdict: str
    recommended_confidence: int

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


# --- Seven Specialized Video Forensics Agent Schemas ---


@dataclass
class VideoInformationOutput:
    url_valid: bool
    accessible: bool
    platform: str
    video_id: str
    canonical_url: str
    title: str
    channel_name: str
    channel_url: str
    duration_label: str
    published_at: str
    thumbnail_url: str
    metadata_sources: List[str]
    access_notes: str
    agent_summary: str

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


@dataclass
class VisualAnalysisOutput:
    visual_inspected: bool
    media_style: str  # 'real_footage' | 'traditional_animation' | 'ai_generated_video' | 'hybrid_or_edited' | 'inaccessible'
    visual_findings: List[str]
    facial_and_motion_notes: str
    rendering_and_lighting_notes: str
    visual_authenticity_score: int
    inconsistencies_detected: List[str]
    limitations: List[str]
    agent_summary: str
    frame_assessments: List[Dict[str, Any]] = field(default_factory=list)

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


@dataclass
class AiContentDetectionOutput:
    ai_inspection_completed: bool
    classification_category: str  # 'authentic_real_footage' | 'traditional_non_ai_animation' | 'ai_generated_content' | 'ai_generated_animation' | 'ai_manipulated_content' | 'insufficient_evidence'
    ai_likelihood_score: int  # 0 (no AI indicators) to 100 (strong synthetic indicators)
    ai_indicators: List[str]
    non_ai_indicators: List[str]
    distinction_explanation: str
    agent_summary: str
    manipulation_classification: str = "none"  # 'none' | 'ai_generated' | 'ai_manipulated' | 'traditional_animation' | 'insufficient_evidence'

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


@dataclass
class AudioAnalysisOutput:
    audio_inspected: bool
    speech_present: bool
    voice_classification: str  # 'natural_human_speech' | 'traditional_voice_acting' | 'synthetic_or_cloned_voice' | 'music_or_ambient_only' | 'inaccessible'
    audio_findings: List[str]
    synthetic_voice_indicators: List[str]
    audio_authenticity_score: int
    limitations: List[str]
    agent_summary: str

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


@dataclass
class AudioVideoConsistencyOutput:
    consistency_inspected: bool
    sync_assessment: str  # 'consistent' | 'animated_sync_consistent' | 'mismatch_detected' | 'not_applicable' | 'inaccessible'
    lip_sync_notes: str
    temporal_consistency_notes: str
    consistency_score: int
    mismatches_detected: List[str]
    limitations: List[str]
    agent_summary: str

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


@dataclass
class EvidenceVerificationOutput:
    supporting_evidence: List[str]
    contradicting_evidence: List[str]
    reliability_assessment: str
    recommended_verdict: str  # 'REAL' | 'UNREAL' | 'UNCERTAIN'
    recommended_confidence: int
    signals: List[Dict[str, str]]
    limitations: List[str]
    agent_summary: str

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


@dataclass
class AgentExecutionRecord:
    agent_name: str
    sequence_order: int
    status: str
    latency_ms: int
    retry_count: int
    input_payload: Dict[str, Any]
    output_payload: Optional[Dict[str, Any]] = None
    error_message: Optional[str] = None

    def to_contract_dict(self) -> Dict[str, Any]:
        return {
            "agentName": self.agent_name,
            "executionOrder": self.sequence_order,
            "status": self.status,
            "latencyMs": self.latency_ms,
            "retryCount": self.retry_count,
            "inputPayload": self.input_payload,
            "outputPayload": self.output_payload,
            "errorMessage": self.error_message,
        }


@dataclass
class VerificationReportOutput:
    title: str
    subtitle: str
    media_type: str
    result: str
    confidence: int
    summary: str
    findings: List[str]
    signals: List[Dict[str, str]]
    sources: List[Dict[str, str]]
    uncertainty_notes: str
    thumbnail_url: str = ""
    confidence_explanation: str = ""
    visual_findings: List[str] = field(default_factory=list)
    audio_findings: List[str] = field(default_factory=list)
    ai_indicators: List[str] = field(default_factory=list)
    supporting_evidence: List[str] = field(default_factory=list)
    contradicting_evidence: List[str] = field(default_factory=list)
    agent_summaries: List[Dict[str, str]] = field(default_factory=list)
    limitations: List[str] = field(default_factory=list)
    final_explanation: str = ""
    video_metadata: Optional[Dict[str, Any]] = None
    metric_scores: Optional[Dict[str, int]] = None
    extracted_frames: List[Dict[str, Any]] = field(default_factory=list)
    forensic_details: Optional[Dict[str, Any]] = None
    agent_executions: List[AgentExecutionRecord] = field(default_factory=list)

    def to_contract_dict(self) -> Dict[str, Any]:
        payload: Dict[str, Any] = {
            "title": self.title,
            "subtitle": self.subtitle,
            "mediaType": self.media_type,
            "result": self.result,
            "confidence": self.confidence,
            "summary": self.summary,
            "findings": self.findings,
            "signals": self.signals,
            "sources": self.sources,
            "uncertaintyNotes": self.uncertainty_notes,
            "agentExecutions": [rec.to_contract_dict() for rec in self.agent_executions],
        }
        if self.thumbnail_url:
            payload["thumbnailUrl"] = self.thumbnail_url
        if self.confidence_explanation:
            payload["confidenceExplanation"] = self.confidence_explanation
        if self.visual_findings:
            payload["visualFindings"] = self.visual_findings
        if self.audio_findings:
            payload["audioFindings"] = self.audio_findings
        if self.ai_indicators:
            payload["aiIndicators"] = self.ai_indicators
        if self.supporting_evidence:
            payload["supportingEvidence"] = self.supporting_evidence
        if self.contradicting_evidence:
            payload["contradictingEvidence"] = self.contradicting_evidence
        if self.agent_summaries:
            payload["agentSummaries"] = self.agent_summaries
        if self.limitations:
            payload["limitations"] = self.limitations
        if self.final_explanation:
            payload["finalExplanation"] = self.final_explanation
        if self.video_metadata:
            payload["videoMetadata"] = self.video_metadata
        if self.metric_scores:
            payload["metricScores"] = self.metric_scores
        if self.extracted_frames:
            payload["extractedFrames"] = self.extracted_frames
        if self.forensic_details:
            payload["forensicDetails"] = self.forensic_details
        return payload


def is_valid_http_url(url: str) -> bool:
    try:
        parsed = urlparse(url.strip())
        return parsed.scheme in {"http", "https"} and bool(parsed.netloc)
    except Exception:
        return False


def extract_domain(url: str) -> str:
    try:
        return urlparse(url.strip()).netloc.lower()
    except Exception:
        return ""


def parse_json_object(raw_text: str) -> Dict[str, Any]:
    cleaned = raw_text.strip()
    fence_match = re.search(r"```(?:json)?\s*([\s\S]*?)```", cleaned, re.IGNORECASE)
    if fence_match:
        cleaned = fence_match.group(1).strip()
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start != -1 and end > start:
        cleaned = cleaned[start : end + 1]
    parsed = json.loads(cleaned)
    if not isinstance(parsed, dict):
        raise ValueError("Model output JSON root must be an object.")
    return parsed


def clamp_confidence(value: Any, fallback: int = 55) -> int:
    try:
        numeric = int(round(float(value)))
    except (TypeError, ValueError):
        numeric = fallback
    return max(1, min(99, numeric))


def normalize_video_verdict(value: Any) -> str:
    candidate = str(value or "").strip().upper()
    if candidate in VALID_VIDEO_VERDICTS:
        return candidate
    lower = candidate.lower()
    if "unreal" in lower or "ai-generated" in lower or "synthetic" in lower or "deepfake" in lower or "fake" in lower or "manipulat" in lower:
        return "UNREAL"
    if "uncertain" in lower or "inaccessible" in lower or "insufficient" in lower or "inconclusive" in lower:
        return "UNCERTAIN"
    if "real" in lower or "authentic" in lower or "traditional" in lower or "genuine" in lower:
        return "REAL"
    return "UNCERTAIN"


def normalize_verdict(value: Any) -> str:
    candidate = str(value or "").strip()
    if candidate in VALID_VERDICTS:
        return candidate
    lower = candidate.lower()
    if "unreal" in lower:
        return "UNREAL"
    if "false" in lower or "fabricat" in lower:
        return "Likely False"
    if "manipulat" in lower or "deepfake" in lower or "altered" in lower:
        return "Manipulated"
    if "real" in lower or "authentic" in lower or "verified" in lower:
        return "Likely Real"
    return "Uncertain"


def normalize_media_type(value: Any, mime_type: str = "") -> str:
    if mime_type:
        lower_mime = mime_type.lower()
        if lower_mime.startswith("image/"):
            return "Image"
        if lower_mime.startswith("audio/"):
            return "Audio"
        if lower_mime.startswith("video/"):
            return "Video"
    candidate = str(value or "").strip()
    if candidate in VALID_MEDIA_TYPES:
        return candidate
    lower = candidate.lower()
    if "video" in lower:
        return "Video"
    if "image" in lower or "photo" in lower:
        return "Image"
    if "audio" in lower or "voice" in lower:
        return "Audio"
    return "Text"
