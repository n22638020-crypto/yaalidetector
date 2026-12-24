import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CloudUpload,
  FileVideo,
  Info,
  Lightbulb,
  Link2,
  Loader2,
  Play,
  Upload,
  X,
} from 'lucide-react';
import type { Investigation } from '../types';
import {
  runForensicAnalysisStream,
  type AgentProgressEvent,
} from '../services/apiClient';
import {
  isValidHttpUrl,
  looksLikeVideoUrl,
  normalizeSubmittedUrl,
} from '../utils/truthlens';
import {
  InvestigationProcessView,
  type AgentProcessStep,
} from './InvestigationProcessView';

interface NewInvestigationViewProps {
  initialMode?: 'url' | 'upload';
  initialUrl?: string;
  autoStartKey?: number;
  onConsumeQueuedUrl?: () => void;
  toolFocus?: string;
  onAnalysisComplete: (
    investigation: Investigation,
    meta: {
      sourceUrl?: string;
      fileName?: string;
      thumbnailUrl?: string;
      videoPreviewUrl?: string;
    }
  ) => void;
}

const INITIAL_CLAIM_STEPS: AgentProcessStep[] = [
  {
    executionOrder: 1,
    agentName: 'CLAIM_EXTRACTION',
    label: 'Claim Extraction Agent',
    description: 'Parsing core claims, entities, and verification questions',
    status: 'pending',
  },
  {
    executionOrder: 2,
    agentName: 'EVIDENCE_RESEARCH',
    label: 'Evidence Research Agent',
    description: 'Gathering grounded reporting and context references',
    status: 'pending',
  },
  {
    executionOrder: 3,
    agentName: 'SOURCE_VERIFICATION',
    label: 'Source Verification Agent',
    description: 'Auditing source credibility and domain provenance',
    status: 'pending',
  },
  {
    executionOrder: 4,
    agentName: 'CROSS_VERIFICATION',
    label: 'Cross-Verification Agent',
    description: 'Comparing claims against corroborating and conflicting data',
    status: 'pending',
  },
  {
    executionOrder: 5,
    agentName: 'BIAS_AND_CONTEXT',
    label: 'Bias & Context Agent',
    description: 'Evaluating framing bias, omission, and manipulation cues',
    status: 'pending',
  },
  {
    executionOrder: 6,
    agentName: 'REASONING',
    label: 'Reasoning Agent',
    description: 'Synthesizing forensic signals and uncertainty bounds',
    status: 'pending',
  },
  {
    executionOrder: 7,
    agentName: 'FINAL_VERDICT',
    label: 'Final Verdict Agent',
    description: 'Compiling calibrated verdict, findings, and citations',
    status: 'pending',
  },
];

const INITIAL_VIDEO_STEPS: AgentProcessStep[] = [
  {
    executionOrder: 1,
    agentName: 'VALIDATING_URL',
    label: 'Validating video URL',
    description: 'Validating submitted video URL and canonical identifier',
    status: 'pending',
  },
  {
    executionOrder: 2,
    agentName: 'VIDEO_INFORMATION',
    label: 'Retrieving video information',
    description: 'Querying supported platform metadata and video stream access',
    status: 'pending',
  },
  {
    executionOrder: 3,
    agentName: 'EXTRACTING_FRAMES',
    label: 'Extracting video frames',
    description: 'Acquiring accessible video frames and stream tracks',
    status: 'pending',
  },
  {
    executionOrder: 4,
    agentName: 'VISUAL_ANALYSIS',
    label: 'Analyzing visual content',
    description: 'Inspecting frames, facial dynamics, and AI-generation patterns',
    status: 'pending',
  },
  {
    executionOrder: 5,
    agentName: 'AUDIO_ANALYSIS',
    label: 'Analyzing audio',
    description: 'Evaluating speech characteristics and synthetic voice indicators',
    status: 'pending',
  },
  {
    executionOrder: 6,
    agentName: 'AUDIO_VIDEO_CONSISTENCY',
    label: 'Checking audio-video consistency',
    description: 'Checking lip-movement synchronization and temporal coherence',
    status: 'pending',
  },
  {
    executionOrder: 7,
    agentName: 'EVIDENCE_VERIFICATION',
    label: 'Verifying evidence',
    description: 'Weighing supporting and contradicting forensic evidence',
    status: 'pending',
  },
  {
    executionOrder: 8,
    agentName: 'FINAL_VERDICT',
    label: 'Generating final verdict',
    description: 'Compiling calibrated verdict (REAL / UNREAL / UNCERTAIN) and explanation',
    status: 'pending',
  },
];

function looksLikeVideoSubmission(urlOrClaim: string, file?: File | null): boolean {
  if (file) {
    return (
      file.type.startsWith('video/') ||
      /\.(mp4|mov|webm|mkv|avi|m4v)$/i.test(file.name)
    );
  }
  return looksLikeVideoUrl(urlOrClaim);
}

export const NewInvestigationView: React.FC<NewInvestigationViewProps> = ({
  initialMode = 'url',
  initialUrl = '',
  autoStartKey = 0,
  onConsumeQueuedUrl,
  toolFocus,
  onAnalysisComplete,
}) => {
  const [activeTab, setActiveTab] = useState<'url' | 'upload'>(initialMode);
  const [urlInput, setUrlInput] = useState(initialUrl);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [filePreviewUrl, setFilePreviewUrl] = useState<string | undefined>(undefined);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState<string | undefined>(undefined);
  const [liveThumbnailUrl, setLiveThumbnailUrl] = useState<string | undefined>(undefined);
  const [isDragging, setIsDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorDetail, setErrorDetail] = useState<string | null>(null);
  const [requiresUploadFallback, setRequiresUploadFallback] = useState(false);
  const [agentSteps, setAgentSteps] = useState<AgentProcessStep[]>(INITIAL_CLAIM_STEPS);
  const [viewStage, setViewStage] = useState<'input' | 'process'>('input');
  const [lastSubmissionMode, setLastSubmissionMode] = useState<'url' | 'upload' | 'claim'>('url');
  const [lastTargetLabel, setLastTargetLabel] = useState('');
  const [completedInvestigation, setCompletedInvestigation] = useState<{
    investigation: Investigation;
    meta: {
      sourceUrl?: string;
      fileName?: string;
      thumbnailUrl?: string;
      videoPreviewUrl?: string;
    };
  } | null>(null);

  const urlInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const lastAutoStartKeyRef = useRef<number>(0);

  useEffect(() => {
    setActiveTab(initialMode);
    if (initialMode === 'upload') {
      setErrorMessage(null);
      setRequiresUploadFallback(false);
      setViewStage('input');
    }
  }, [initialMode]);

  useEffect(() => {
    if (!autoStartKey || autoStartKey === lastAutoStartKeyRef.current) return;
    if (!initialUrl.trim()) return;
    lastAutoStartKeyRef.current = autoStartKey;
    const normalized = normalizeSubmittedUrl(initialUrl);
    onConsumeQueuedUrl?.();
    setActiveTab('url');
    setUrlInput(normalized);
    void runUrlAnalysis(normalized);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStartKey, initialUrl]);

  const resetAgentProcess = (
    targetLabel: string,
    subMode: 'url' | 'upload' | 'claim',
    isVideoPipeline: boolean
  ) => {
    const template = isVideoPipeline ? INITIAL_VIDEO_STEPS : INITIAL_CLAIM_STEPS;
    setAgentSteps(template.map((s) => ({ ...s })));
    setLiveThumbnailUrl(subMode === 'upload' ? filePreviewUrl : undefined);
    setRequiresUploadFallback(false);
    setErrorDetail(null);
    setCompletedInvestigation(null);
    setLastTargetLabel(targetLabel);
    setLastSubmissionMode(subMode);
    setViewStage('process');
  };

  const applyAgentProgress = (event: AgentProgressEvent) => {
    if (event.thumbnailUrl) {
      setLiveThumbnailUrl(event.thumbnailUrl);
    }
    const targetOrder = event.stageNumber ?? event.executionOrder;
    setAgentSteps((prev) =>
      prev.map((step) => {
        if (
          step.executionOrder !== targetOrder &&
          step.agentName !== event.agentName
        ) {
          return step;
        }
        if (event.type === 'agent_started') {
          return {
            ...step,
            status: 'running',
            label: event.label || step.label,
            description: event.detail || step.description,
          };
        }
        if (event.type === 'agent_completed') {
          return {
            ...step,
            status: event.status === 'FAILED' ? 'failed' : 'completed',
            latencyMs: event.latencyMs,
            summary: event.summary || step.description,
          };
        }
        return {
          ...step,
          status: 'failed',
          summary: event.error || 'Agent step encountered an error.',
        };
      })
    );
  };

  const handleSelectMode = (mode: 'url' | 'upload') => {
    setActiveTab(mode);
    setErrorMessage(null);
    if (mode === 'url') {
      setTimeout(() => urlInputRef.current?.focus(), 60);
    } else {
      setTimeout(() => fileInputRef.current?.click(), 60);
    }
  };

  const handleFileChosen = (file: File | null) => {
    if (!file) return;
    const maxBytes = 500 * 1024 * 1024;
    if (file.size > maxBytes) {
      setErrorMessage('File exceeds the 500MB maximum upload limit.');
      return;
    }
    setErrorMessage(null);
    setSelectedFile(file);
    setActiveTab('upload');

    if (file.type.startsWith('image/')) {
      setVideoPreviewUrl(undefined);
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setFilePreviewUrl(reader.result);
        }
      };
      reader.readAsDataURL(file);
    } else if (
      file.type.startsWith('video/') ||
      /\.(mp4|mov|webm|mkv|avi|m4v)$/i.test(file.name)
    ) {
      setFilePreviewUrl(undefined);
      setVideoPreviewUrl(URL.createObjectURL(file));
    } else {
      setFilePreviewUrl(undefined);
      setVideoPreviewUrl(undefined);
    }
  };

  const readFileAsBase64 = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = typeof reader.result === 'string' ? reader.result : '';
        const commaIndex = result.indexOf(',');
        resolve(commaIndex !== -1 ? result.slice(commaIndex + 1) : result);
      };
      reader.onerror = () => reject(new Error('Failed to read media file.'));
      reader.readAsDataURL(file);
    });

  const runUrlAnalysis = async (rawTarget: string) => {
    const trimmed = rawTarget.trim();
    if (!trimmed) {
      setErrorMessage('Please paste a video or article URL (or a claim) to analyze.');
      return;
    }

    const normalized = normalizeSubmittedUrl(trimmed);
    const isUrl = isValidHttpUrl(normalized);
    const looksLikeUrl =
      trimmed.includes('.') &&
      !trimmed.includes(' ') &&
      /^[a-zA-Z0-9][a-zA-Z0-9.-]*\.[a-zA-Z]{2,}/.test(trimmed);

    if (looksLikeUrl && !isUrl) {
      setErrorMessage('Please enter a valid http:// or https:// URL.');
      return;
    }

    if (normalized !== urlInput) {
      setUrlInput(normalized);
    }

    const isVideo = isUrl && looksLikeVideoSubmission(normalized);
    setErrorMessage(null);
    resetAgentProcess(normalized, isUrl ? 'url' : 'claim', isVideo);
    setLoading(true);
    try {
      const investigation = await runForensicAnalysisStream(
        {
          mode: isUrl ? 'url' : 'claim',
          url: isUrl ? normalized : undefined,
          claim: isUrl ? undefined : normalized,
          toolFocus,
        },
        applyAgentProgress
      );
      const meta = {
        sourceUrl: isUrl ? normalized : undefined,
        thumbnailUrl: investigation.thumbnailUrl || liveThumbnailUrl,
      };
      setCompletedInvestigation({ investigation, meta });
      onAnalysisComplete(investigation, meta);
    } catch (err: unknown) {
      const apiErr = err as Error & {
        errorCode?: string;
        requiresUpload?: boolean;
        errorDetail?: string;
      };
      const needsUpload =
        Boolean(apiErr?.requiresUpload) ||
        apiErr?.errorCode === 'VIDEO_ACCESS_UNAVAILABLE' ||
        (err instanceof Error && err.message.includes('Video access unavailable'));
      setRequiresUploadFallback(needsUpload);
      setErrorDetail(apiErr?.errorDetail || null);
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to complete AI analysis.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleAnalyzeUrl = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    await runUrlAnalysis(urlInput);
  };

  const handleAnalyzeFile = async () => {
    if (!selectedFile) {
      setErrorMessage('Please select or drop a media file to analyze.');
      return;
    }

    const isVideo = looksLikeVideoSubmission('', selectedFile);
    setErrorMessage(null);
    resetAgentProcess(selectedFile.name, 'upload', isVideo);
    setLoading(true);
    try {
      const canInline = selectedFile.size <= 14 * 1024 * 1024;
      const base64 = canInline ? await readFileAsBase64(selectedFile) : undefined;

      const investigation = await runForensicAnalysisStream(
        {
          mode: 'file',
          fileName: selectedFile.name,
          mimeType: selectedFile.type || 'video/mp4',
          fileDataBase64: base64,
          claim: !canInline
            ? `Uploaded file "${selectedFile.name}" (${Math.round(selectedFile.size / (1024 * 1024))}MB, ${selectedFile.type || 'media'})`
            : undefined,
          toolFocus,
        },
        applyAgentProgress
      );
      const meta = {
        fileName: selectedFile.name,
        thumbnailUrl: filePreviewUrl || investigation.thumbnailUrl,
        videoPreviewUrl:
          selectedFile.type.startsWith('video/') ||
          /\.(mp4|mov|webm|mkv|avi|m4v)$/i.test(selectedFile.name)
            ? videoPreviewUrl
            : undefined,
      };
      setCompletedInvestigation({ investigation, meta });
      onAnalysisComplete(investigation, meta);
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to analyze uploaded media.'
      );
    } finally {
      setLoading(false);
    }
  };

  const completedCount = agentSteps.filter((s) => s.status === 'completed').length;
  const activeStep = agentSteps.find((s) => s.status === 'running');

  if (viewStage === 'process') {
    return (
      <InvestigationProcessView
        targetLabel={lastTargetLabel}
        mode={lastSubmissionMode}
        toolFocus={toolFocus}
        thumbnailUrl={liveThumbnailUrl || (lastSubmissionMode === 'upload' ? filePreviewUrl : undefined)}
        videoPreviewUrl={lastSubmissionMode === 'upload' ? videoPreviewUrl : undefined}
        requiresUpload={requiresUploadFallback}
        steps={agentSteps}
        loading={loading}
        errorMessage={errorMessage}
        errorDetail={errorDetail}
        hasCompletedReport={Boolean(completedInvestigation)}
        onBackToInput={() => {
          setErrorMessage(null);
          setErrorDetail(null);
          setRequiresUploadFallback(false);
          setViewStage('input');
        }}
        onUploadVideo={() => {
          setErrorMessage(null);
          setErrorDetail(null);
          setRequiresUploadFallback(false);
          setViewStage('input');
          setActiveTab('upload');
          setTimeout(() => {
            fileInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }, 80);
        }}
        onRetry={() => {
          if (lastSubmissionMode === 'upload') {
            void handleAnalyzeFile();
          } else {
            void handleAnalyzeUrl();
          }
        }}
        onViewReport={() => {
          if (completedInvestigation) {
            onAnalysisComplete(
              completedInvestigation.investigation,
              completedInvestigation.meta
            );
          }
        }}
      />
    );
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
      {/* Left Main Column (~68%) matching Figma Screen 3 */}
      <div className="xl:col-span-8 space-y-3.5">
        {/* Top Banner + Mode Switcher */}
        <section className="tl-card rounded-2xl p-5 relative overflow-hidden">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
            <div className="md:col-span-7 space-y-2.5">
              <div className="text-[11px] font-semibold tracking-[0.16em] text-[#7CE7FF] uppercase">
                {toolFocus ? `NEW INVESTIGATION · ${toolFocus.toUpperCase()}` : 'NEW INVESTIGATION'}
              </div>
              <h1 className="text-[28px] sm:text-[32px] font-bold text-white tracking-tight leading-tight">
                Start a New Investigation
              </h1>
              <p className="text-[13.5px] text-[#A2B8D3] leading-relaxed">
                Upload a video or provide a URL to analyze with AI. We&apos;ll examine the media, check sources, detect potential deepfakes, and uncover the truth.
              </p>

              {/* Video URL / Upload File Toggle Pills matching Figma */}
              <div className="pt-1.5 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => handleSelectMode('url')}
                  className={`h-11 px-6 rounded-xl text-[14px] font-semibold flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
                    activeTab === 'url'
                      ? 'tl-btn-cyan'
                      : 'bg-[#04152D]/85 border border-cyan-500/35 text-white hover:border-cyan-300'
                  }`}
                >
                  <Link2 className="w-4 h-4" />
                  <span>Video URL</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectMode('upload')}
                  className={`h-11 px-6 rounded-xl text-[14px] font-semibold flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
                    activeTab === 'upload'
                      ? 'tl-btn-cyan'
                      : 'bg-[#04152D]/85 border border-cyan-500/35 text-white hover:border-cyan-300'
                  }`}
                >
                  <Upload className="w-4 h-4" />
                  <span>Upload File</span>
                </button>
              </div>
            </div>

            {/* Right Glowing Holographic Play Graphic matching Figma Screen 3 */}
            <div className="md:col-span-5 flex items-center justify-end gap-3">
              <div className="animate-tl-float relative w-[170px] h-[145px] rounded-2xl border border-cyan-400/50 bg-[#041936]/80 shadow-[0_0_28px_rgba(0,229,255,0.22)] flex flex-col items-center justify-center overflow-hidden">
                <div
                  className="absolute inset-0 opacity-30"
                  style={{
                    background:
                      'radial-gradient(circle at center, rgba(0,229,255,0.45) 0%, transparent 70%)',
                  }}
                />
                <div
                  aria-hidden="true"
                  className="animate-tl-scan absolute left-0 right-0 top-0 h-0.5 bg-gradient-to-r from-transparent via-[#00E5FF] to-transparent opacity-80"
                />
                <div className="relative w-12 h-12 rounded-xl bg-[#00E5FF] flex items-center justify-center shadow-[0_0_20px_rgba(0,229,255,0.65)] z-10">
                  <span className="animate-tl-radar absolute inset-0 rounded-xl border border-cyan-200/80" />
                  <Play className="w-5 h-5 fill-[#02101D] text-[#02101D] ml-0.5 relative z-10" />
                </div>
                <div className="mt-3 w-24 space-y-1.5 relative z-10">
                  <div className="h-1 rounded-full bg-cyan-300/60 w-full" />
                  <div className="h-1 rounded-full bg-cyan-400/35 w-3/4 mx-auto" />
                </div>
              </div>

              <div className="hidden sm:flex flex-col justify-between h-[155px] text-[9px] font-medium tracking-wider text-[#7EA0C4] text-right shrink-0">
                <div className="space-y-1.5">
                  <div>REAL<br />MEDIA</div>
                  <div>DEEPFAKE<br />DETECTION</div>
                  <div>SOURCE<br />ANALYSIS</div>
                  <div>TRUTH<br />INSIGHTS</div>
                </div>
                <div className="text-[8px] text-[#5F82A8] pt-1 leading-tight">
                  SAME MEDIA.<br />A CLEARER TOMORROW.
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Error Banner */}
        {errorMessage && (
          <div
            role="alert"
            className="rounded-xl border border-rose-500/50 bg-rose-950/50 px-4 py-3 flex items-center justify-between gap-3 text-sm text-rose-200"
          >
            <div className="flex items-center gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{errorMessage}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              aria-label="Dismiss error"
              className="p-1 text-rose-300 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Analyze a Video from URL Card */}
        <form
          onSubmit={handleAnalyzeUrl}
          className={`tl-card rounded-2xl p-5 sm:p-6 space-y-4 transition-all ${
            activeTab === 'url' ? 'ring-1 ring-cyan-400/40' : 'opacity-90'
          }`}
        >
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#051B38] border border-cyan-400/40 flex items-center justify-center shrink-0 mt-0.5">
              <Link2 className="w-4 h-4 text-[#00E5FF]" />
            </div>
            <div>
              <h2 className="text-[17px] font-bold text-white">Analyze a Video from URL</h2>
              <p className="text-[13px] text-[#8FA8C8] mt-0.5">
                Paste a video URL from YouTube, Twitter/X, TikTok, or any public source.
              </p>
            </div>
          </div>

          <div className="tl-input rounded-xl px-4 h-12 flex items-center gap-3">
            <Link2 className="w-4 h-4 text-[#7C96B6] shrink-0" />
            <input
              ref={urlInputRef}
              type="text"
              value={urlInput}
              onChange={(e) => {
                setUrlInput(e.target.value);
                if (activeTab !== 'url') setActiveTab('url');
              }}
              placeholder="https://www.youtube.com/watch?v=..."
              aria-label="Media URL or claim"
              className="w-full bg-transparent text-sm text-white placeholder:text-[#5F7A99] focus:outline-none"
            />
            {urlInput && (
              <button
                type="button"
                onClick={() => setUrlInput('')}
                aria-label="Clear URL"
                className="text-[#7C96B6] hover:text-white p-1"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <div className="flex-1 rounded-xl bg-[#04152D]/80 border border-cyan-500/25 px-3.5 py-2.5 flex items-start gap-2.5 text-[12px] text-[#8FA8C8]">
              <Info className="w-4 h-4 text-[#00E5FF] shrink-0 mt-0.5" />
              <span>
                Supported platforms: YouTube, Twitter/X, TikTok, Facebook, Instagram, Reddit and more. Make sure the video is publicly accessible.
              </span>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="tl-btn-cyan h-12 px-6 rounded-xl font-semibold text-[14.5px] flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              {loading && activeTab === 'url' ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Analyzing ({completedCount}/{agentSteps.length})...</span>
                </>
              ) : (
                <>
                  <span>Start AI Analysis</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </div>
        </form>

        {/* OR Divider */}
        <div className="flex items-center gap-3 px-2">
          <div className="h-px flex-1 bg-cyan-500/25" />
          <span className="text-xs font-semibold tracking-wider text-[#8FA8C8]">OR</span>
          <div className="h-px flex-1 bg-cyan-500/25" />
        </div>

        {/* Upload a Video File Card */}
        <section
          className={`tl-card rounded-2xl p-5 sm:p-6 space-y-4 transition-all ${
            activeTab === 'upload' ? 'ring-1 ring-cyan-400/40' : 'opacity-95'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-[#051B38] border border-cyan-400/40 flex items-center justify-center shrink-0 mt-0.5">
                <Upload className="w-4 h-4 text-[#00E5FF]" />
              </div>
              <div>
                <h2 className="text-[17px] font-bold text-white">Upload a Video File</h2>
                <p className="text-[13px] text-[#8FA8C8] mt-0.5">
                  Drag and drop a video file, or click to browse.
                </p>
              </div>
            </div>

            {selectedFile && (
              <button
                type="button"
                onClick={handleAnalyzeFile}
                disabled={loading}
                className="tl-btn-cyan h-10 px-5 rounded-xl font-semibold text-sm flex items-center gap-2 cursor-pointer whitespace-nowrap disabled:opacity-60"
              >
                {loading && activeTab === 'upload' ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Analyzing ({completedCount}/{agentSteps.length})...</span>
                  </>
                ) : (
                  <>
                    <span>Analyze File</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            )}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="video/*,image/*,audio/*"
            onChange={(e) => handleFileChosen(e.target.files?.[0] || null)}
            className="sr-only"
            aria-label="Upload media file"
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              handleFileChosen(e.dataTransfer.files?.[0] || null);
            }}
            className={`w-full rounded-xl border-2 border-dashed px-6 py-6 flex flex-col items-center justify-center text-center transition-colors cursor-pointer ${
              isDragging
                ? 'border-[#00E5FF] bg-cyan-500/10'
                : 'border-cyan-500/40 bg-[#04142B]/60 hover:border-cyan-400/75 hover:bg-[#051B38]/75'
            }`}
          >
            {selectedFile ? (
              <div className="flex flex-col items-center gap-2">
                <FileVideo className="w-8 h-8 text-[#00E5FF]" />
                <div className="text-sm font-semibold text-white">{selectedFile.name}</div>
                <div className="text-xs text-[#8FA8C8] tabular-nums">
                  {(selectedFile.size / (1024 * 1024)).toFixed(2)} MB · Click to choose another file
                </div>
              </div>
            ) : (
              <>
                <CloudUpload className="w-8 h-8 text-[#00E5FF] mb-2" />
                <div className="text-[14.5px] font-semibold text-white">
                  Drag and drop a video file here
                </div>
                <div className="text-[13px] text-[#9EB4CF] mt-0.5">or click to browse</div>
                <div className="text-[11.5px] text-[#7E9AB8] mt-1.5">
                  Supported formats: MP4, MOV, WEBM (Max size: 500MB)
                </div>
              </>
            )}
          </button>
        </section>
      </div>

      {/* Right Column (~32%) matching Figma Screen 3 + Interactive Agent Pipeline Visibility */}
      <div className="xl:col-span-4 space-y-4">
        {/* How It Works Card */}
        <section className="tl-card rounded-2xl p-5 sm:p-6">
          <h2 className="text-[17px] font-bold text-white mb-5">How It Works</h2>
          <ol className="space-y-6 relative">
            <div
              className="absolute left-4 top-5 bottom-8 w-px bg-cyan-500/35"
              aria-hidden="true"
            />
            <li className="flex items-start gap-3.5 relative z-10">
              <div className="w-8 h-8 rounded-full bg-[#051E3E] border border-[#00E5FF] text-[#00E5FF] text-sm font-bold flex items-center justify-center shrink-0 tabular-nums shadow-[0_0_12px_rgba(0,229,255,0.25)]">
                1
              </div>
              <div>
                <h3 className="text-[14.5px] font-semibold text-white">Provide Media</h3>
                <p className="text-[12.5px] text-[#8FA8C8] mt-1 leading-relaxed">
                  Enter a video URL or upload a file (MP4, MOV, WEBM).
                </p>
              </div>
            </li>

            <li className="flex items-start gap-3.5 relative">
              <div
                className={`w-8 h-8 rounded-full bg-[#051E3E] border text-sm font-bold flex items-center justify-center shrink-0 tabular-nums shadow-[0_0_12px_rgba(0,229,255,0.25)] ${
                  loading
                    ? 'border-[#00E5FF] text-[#00E5FF] ring-2 ring-[#00E5FF]/40'
                    : 'border-[#00E5FF] text-[#00E5FF]'
                }`}
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : '2'}
              </div>
              <div>
                <h3 className="text-[14.5px] font-semibold text-white">
                  AI Analysis {loading ? `(${completedCount}/7 Agents)` : ''}
                </h3>
                <p className="text-[12.5px] text-[#8FA8C8] mt-1 leading-relaxed">
                  {activeStep
                    ? `${activeStep.label}: ${activeStep.description}`
                    : 'Our seven specialized agents examine claims, sources, bias, and manipulation signals.'}
                </p>
              </div>
            </li>

            <li className="flex items-start gap-3.5 relative">
              <div className="w-8 h-8 rounded-full bg-[#051E3E] border border-[#00E5FF] text-[#00E5FF] text-sm font-bold flex items-center justify-center shrink-0 tabular-nums shadow-[0_0_12px_rgba(0,229,255,0.25)]">
                3
              </div>
              <div>
                <h3 className="text-[14.5px] font-semibold text-white">Get Results</h3>
                <p className="text-[12.5px] text-[#8FA8C8] mt-1 leading-relaxed">
                  Receive a detailed report with findings, confidence scores, and source verification.
                </p>
              </div>
            </li>
          </ol>
        </section>

        {/* Tips for Best Results Card */}
        <section className="tl-card rounded-2xl p-5 sm:p-6">
          <div className="flex items-center gap-2.5 mb-4">
            <Lightbulb className="w-5 h-5 text-[#00E5FF]" />
            <h2 className="text-[17px] font-bold text-white">Tips for Best Results</h2>
          </div>

          <ul className="space-y-3.5">
            {[
              'Use the highest quality video available',
              'Ensure the content is publicly accessible',
              'Longer videos provide more context',
              'Include original source links when possible',
              'Our AI works best with real-world content',
            ].map((tip) => (
              <li key={tip} className="flex items-start gap-3 text-[13px] text-[#B8CCE4]">
                <span className="w-5 h-5 rounded-full bg-[#00E5FF] text-[#02101D] flex items-center justify-center shrink-0 mt-0.5">
                  <Check className="w-3 h-3 stroke-[3]" />
                </span>
                <span>{tip}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
};
