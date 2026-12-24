import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  Clock,
  FileText,
  Link2,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react';

export type AgentStepStatus = 'pending' | 'running' | 'completed' | 'failed';

export interface AgentProcessStep {
  executionOrder: number;
  agentName: string;
  label: string;
  description: string;
  status: AgentStepStatus;
  latencyMs?: number;
  summary?: string;
}

interface InvestigationProcessViewProps {
  targetLabel: string;
  mode: 'url' | 'upload' | 'claim';
  toolFocus?: string;
  thumbnailUrl?: string;
  videoPreviewUrl?: string;
  requiresUpload?: boolean;
  steps: AgentProcessStep[];
  loading: boolean;
  errorMessage: string | null;
  errorDetail?: string | null;
  hasCompletedReport: boolean;
  onBackToInput: () => void;
  onUploadVideo?: () => void;
  onRetry: () => void;
  onViewReport?: () => void;
}

export const InvestigationProcessView: React.FC<InvestigationProcessViewProps> = ({
  targetLabel,
  mode,
  toolFocus,
  thumbnailUrl,
  videoPreviewUrl,
  requiresUpload = false,
  steps,
  loading,
  errorMessage,
  errorDetail = null,
  hasCompletedReport,
  onBackToInput,
  onUploadVideo,
  onRetry,
  onViewReport,
}) => {
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  useEffect(() => {
    if (!loading) return;
    setElapsedSeconds(0);
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [loading]);

  const completedCount = steps.filter((s) => s.status === 'completed').length;
  const activeStep = steps.find((s) => s.status === 'running');
  const progressPercent = Math.min(
    100,
    Math.round(((completedCount + (activeStep ? 0.45 : 0)) / steps.length) * 100)
  );

  const radius = 38;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (progressPercent / 100) * circumference;

  const formatDuration = (secs: number) => {
    const mins = Math.floor(secs / 60)
      .toString()
      .padStart(2, '0');
    const rem = (secs % 60).toString().padStart(2, '0');
    return `${mins}:${rem}`;
  };

  const formatLatency = (ms?: number) => {
    if (typeof ms !== 'number') return '';
    if (ms >= 1000) return `${(ms / 1000).toFixed(1)}s`;
    return `${ms}ms`;
  };

  return (
    <div className="space-y-4">
      {/* Breadcrumb & Top Header matching Figma Investigation workspace layout */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-1.5 text-xs text-[#7E9AB8]">
            <button
              type="button"
              onClick={onBackToInput}
              className="hover:text-[#00E5FF] transition-colors cursor-pointer"
            >
              Investigations
            </button>
            <ChevronRight className="w-3.5 h-3.5 text-[#5F82A8]" />
            <span className="text-[#CBE0F5] font-medium">Investigation Process</span>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-[28px] sm:text-[32px] font-bold text-white tracking-tight leading-tight">
              Investigation Process
            </h1>

            {errorMessage ? (
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-rose-950/60 border border-rose-500/50 text-xs">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                <div>
                  <div className="font-semibold text-rose-200 leading-tight">Pipeline Halted</div>
                  <div className="text-[10.5px] text-rose-300/80 leading-tight">
                    Review error details below
                  </div>
                </div>
              </div>
            ) : completedCount === steps.length ? (
              <div className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-xl bg-[#0D382B]/70 border border-[#047857] text-xs">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <div>
                  <div className="font-semibold text-emerald-300 leading-tight">
                    Analysis Complete
                  </div>
                  <div className="text-[10.5px] text-emerald-200/80 leading-tight">
                    All {steps.length} verification stages completed
                  </div>
                </div>
              </div>
            ) : (
              <div className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-xl bg-[#052347]/80 border border-cyan-400/50 text-xs shadow-[0_0_16px_rgba(0,229,255,0.16)]">
                <Loader2 className="w-4 h-4 text-[#00E5FF] animate-spin shrink-0" />
                <div>
                  <div className="font-semibold text-[#5CF9FF] leading-tight">
                    Multi-Agent Pipeline Active
                  </div>
                  <div className="text-[10.5px] text-[#9EB4CF] leading-tight tabular-nums">
                    {activeStep
                      ? `Stage ${activeStep.executionOrder} of ${steps.length} · ${activeStep.label}`
                      : `Completed ${completedCount} of ${steps.length} stages`}
                  </div>
                </div>
              </div>
            )}
          </div>

          <p className="text-sm text-[#9EB4CF] truncate max-w-2xl">
            {targetLabel}
          </p>
        </div>

        {/* Right Toolbar */}
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onBackToInput}
            className="h-10 px-4 rounded-xl bg-[#04152D]/90 border border-cyan-500/35 hover:border-cyan-300 text-xs sm:text-sm font-medium text-[#CBE0F5] hover:text-white flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Investigation</span>
          </button>

          {errorMessage && requiresUpload && onUploadVideo && (
            <button
              type="button"
              onClick={onUploadVideo}
              className="tl-btn-cyan h-10 px-4 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-4 h-4" />
              <span>Upload Video File</span>
            </button>
          )}

          {errorMessage && (
            <button
              type="button"
              onClick={onRetry}
              className={
                requiresUpload
                  ? 'h-10 px-4 rounded-xl bg-[#04152D]/90 border border-cyan-500/35 hover:border-cyan-300 text-xs sm:text-sm font-medium text-[#CBE0F5] hover:text-white flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap'
                  : 'tl-btn-cyan h-10 px-4 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 cursor-pointer whitespace-nowrap'
              }
            >
              <RotateCcw className="w-4 h-4" />
              <span>Retry Analysis</span>
            </button>
          )}

          {hasCompletedReport && onViewReport && (
            <button
              type="button"
              onClick={onViewReport}
              className="tl-btn-cyan h-10 px-4 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 cursor-pointer whitespace-nowrap"
            >
              <span>Open Investigation Report</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Notice / Error Alert if pipeline stopped or upload required */}
      {errorMessage && (
        <div
          role={requiresUpload ? 'status' : 'alert'}
          className={`rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm ${
            requiresUpload
              ? 'border-amber-500/50 bg-amber-950/35 text-amber-100'
              : 'border-rose-500/50 bg-rose-950/50 text-rose-200'
          }`}
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertCircle
              className={`w-4 h-4 shrink-0 mt-0.5 ${
                requiresUpload ? 'text-amber-300' : 'text-rose-400'
              }`}
            />
            <div className="space-y-0.5 min-w-0">
              <div className="font-medium">{errorMessage}</div>
              {errorDetail && (
                <div className="text-xs opacity-90 leading-relaxed">{errorDetail}</div>
              )}
            </div>
          </div>
          {requiresUpload && onUploadVideo && (
            <button
              type="button"
              onClick={onUploadVideo}
              className="tl-btn-cyan h-9 px-3.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Upload Video File</span>
            </button>
          )}
        </div>
      )}

      {/* Main Two-Column Grid matching Figma Report / Process Architecture */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Left Main Column (8 cols) */}
        <div className="xl:col-span-8 space-y-4">
          {/* Overall Pipeline Progress Card */}
          <section
            aria-label="Multi-Agent Verification Process"
            className="tl-card rounded-2xl p-5 sm:p-6 relative overflow-hidden"
          >
            <div className="flex flex-col sm:flex-row sm:items-center gap-5">
              {/* Glowing Circular Ring */}
              <div className="relative w-24 h-24 shrink-0 flex items-center justify-center mx-auto sm:mx-0">
                <svg className="w-24 h-24 -rotate-90" viewBox="0 0 92 92">
                  <circle
                    cx="46"
                    cy="46"
                    r={radius}
                    fill="none"
                    stroke="rgba(14,165,233,0.18)"
                    strokeWidth="7"
                  />
                  <motion.circle
                    cx="46"
                    cy="46"
                    r={radius}
                    fill="none"
                    stroke="#00E5FF"
                    strokeWidth="7"
                    strokeLinecap="round"
                    strokeDasharray={circumference}
                    animate={{ strokeDashoffset: dashOffset }}
                    transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                  />
                </svg>
                <div className="absolute flex flex-col items-center justify-center text-center">
                  <span className="text-lg font-bold text-white font-mono tabular-nums leading-none">
                    {progressPercent}%
                  </span>
                  <span className="text-[10px] text-[#8FA8C8] font-mono mt-0.5">
                    {completedCount}/{steps.length}
                  </span>
                </div>
              </div>

              {/* Status Narrative & Progress Bar */}
              <div className="flex-1 min-w-0 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-wider text-[#00E5FF]">
                      Seven-Agent Orchestrator
                    </div>
                    <h2 className="text-lg font-bold text-white mt-0.5">
                      {activeStep
                        ? `Running ${activeStep.label}`
                        : completedCount === steps.length
                          ? 'Verification Synthesis Complete'
                          : errorMessage
                            ? 'Pipeline Interrupted'
                            : 'Initializing Security & Agent Handoff'}
                    </h2>
                  </div>

                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#04152D] border border-cyan-500/30 text-xs font-mono text-[#7CE7FF] tabular-nums">
                    <Clock className="w-3.5 h-3.5 text-[#00E5FF]" />
                    <span>{formatDuration(elapsedSeconds)}</span>
                  </div>
                </div>

                <p className="text-sm text-[#A2B8D3] leading-relaxed">
                  {activeStep
                    ? activeStep.description
                    : completedCount === steps.length
                      ? 'All forensic modules have finished cross-checking claims, source authority, framing bias, and calibrated confidence metrics.'
                      : 'Each agent executes sequentially with strict schema validation and zero-fabrication source constraints.'}
                </p>

                <div className="h-2 rounded-full bg-[#031024] overflow-hidden border border-cyan-500/20">
                  <motion.div
                    animate={{ width: `${Math.max(6, progressPercent)}%` }}
                    transition={{ duration: 0.35, ease: 'easeOut' }}
                    className="h-full rounded-full bg-gradient-to-r from-[#0EA5E9] via-[#00E5FF] to-[#5CF9FF]"
                  />
                </div>
              </div>
            </div>
          </section>

          {/* Seven-Agent Step Pipeline Card styled identically to Verified Findings */}
          <section className="tl-card rounded-2xl p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-cyan-500/20">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-full bg-[#051B38] border border-cyan-400/45 flex items-center justify-center">
                  <Sparkles className="w-4 h-4 text-[#00E5FF]" />
                </div>
                <div>
                  <h2 className="text-[17px] font-bold text-white leading-tight">
                    Agent Execution Pipeline
                  </h2>
                  <p className="text-xs text-[#8FA8C8] mt-0.5">
                    Real-time stage progression across all seven forensic verification agents
                  </p>
                </div>
              </div>

              <span className="px-3 py-1 rounded-lg bg-[#04152D] border border-cyan-500/30 text-xs font-mono font-semibold text-[#00E5FF] tabular-nums">
                {completedCount} / {steps.length} Verified
              </span>
            </div>

            <div className="divide-y divide-cyan-500/15">
              {steps.map((step) => {
                const isRunning = step.status === 'running';
                const isDone = step.status === 'completed';
                const isFailed = step.status === 'failed';

                return (
                  <div
                    key={step.agentName}
                    className={`py-3.5 px-2 -mx-2 rounded-xl transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      isRunning ? 'bg-[#062246]/65' : ''
                    }`}
                  >
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <div
                        className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 mt-0.5 text-xs font-bold border ${
                          isRunning
                            ? 'border-[#00E5FF] bg-[#052347] text-[#00E5FF] shadow-[0_0_12px_rgba(0,229,255,0.35)]'
                            : isDone
                              ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-300'
                              : isFailed
                                ? 'border-rose-400 bg-rose-500/20 text-rose-300'
                                : 'border-cyan-500/30 bg-[#04142B] text-[#7E9AB8]'
                        }`}
                      >
                        {isRunning ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : isDone ? (
                          <CheckCircle2 className="w-4 h-4" />
                        ) : isFailed ? (
                          <AlertCircle className="w-4 h-4" />
                        ) : (
                          step.executionOrder
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-white">
                            {step.executionOrder}. {step.label}
                          </span>
                        </div>
                        <p className="text-xs text-[#9EB4CF] mt-0.5 leading-relaxed">
                          {step.summary || step.description}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 pl-11 sm:pl-0">
                      {isRunning && (
                        <span className="px-3 py-1 rounded-full text-[11px] font-semibold border border-cyan-400/70 bg-cyan-500/20 text-[#5CF9FF] whitespace-nowrap">
                          Running...
                        </span>
                      )}
                      {isDone && (
                        <span className="px-3 py-1 rounded-full text-[11px] font-semibold border border-emerald-500/50 bg-[#0D382B]/80 text-emerald-300 font-mono tabular-nums whitespace-nowrap">
                          Done {step.latencyMs !== undefined ? `· ${formatLatency(step.latencyMs)}` : ''}
                        </span>
                      )}
                      {isFailed && (
                        <span className="px-3 py-1 rounded-full text-[11px] font-semibold border border-rose-500/50 bg-rose-950/70 text-rose-300 whitespace-nowrap">
                          Failed
                        </span>
                      )}
                      {step.status === 'pending' && (
                        <span className="px-3 py-1 rounded-full text-[11px] font-medium border border-cyan-500/20 bg-[#04142B]/80 text-[#7E9AB8] whitespace-nowrap">
                          Queued
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        {/* Right Sidebar Column (4 cols) */}
        <div className="xl:col-span-4 space-y-4">
          {/* Submitted Target Summary Card */}
          <section className="tl-card rounded-2xl p-5 space-y-3.5">
            <div className="flex items-center gap-2.5">
              {mode === 'upload' ? (
                <Upload className="w-4 h-4 text-[#00E5FF]" />
              ) : mode === 'url' ? (
                <Link2 className="w-4 h-4 text-[#00E5FF]" />
              ) : (
                <FileText className="w-4 h-4 text-[#00E5FF]" />
              )}
              <h2 className="text-[16px] font-bold text-white">Target Under Review</h2>
            </div>

            {videoPreviewUrl ? (
              <div className="rounded-xl overflow-hidden border border-cyan-500/25 bg-[#031226] aspect-video">
                <video
                  src={videoPreviewUrl}
                  poster={thumbnailUrl}
                  controls
                  playsInline
                  muted
                  className="w-full h-full object-cover"
                />
              </div>
            ) : thumbnailUrl ? (
              <div className="rounded-xl overflow-hidden border border-cyan-500/25 bg-[#031226] aspect-video">
                <img
                  src={thumbnailUrl}
                  alt="Submitted media preview"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            ) : null}

            <div className="tl-card-subtle rounded-xl p-3.5 space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#7CE7FF]">
                {toolFocus ? `${toolFocus} · ` : ''}
                {mode === 'upload' ? 'Uploaded Media File' : mode === 'url' ? 'Source URL' : 'Submitted Claim'}
              </div>
              <p className="text-xs text-[#D6E4F4] break-words leading-relaxed">
                {targetLabel}
              </p>
            </div>
          </section>

          {/* Live Telemetry & Agent Milestones */}
          <section className="tl-card rounded-2xl p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#00E5FF]" />
                <h2 className="text-[16px] font-bold text-white">Live Verification Log</h2>
              </div>
              <span className="text-[11px] font-mono text-[#7CE7FF] tabular-nums">
                {completedCount}/{steps.length}
              </span>
            </div>

            <div className="space-y-2.5">
              {steps.map((step) => (
                <div key={step.agentName} className="flex items-start gap-2.5 text-xs">
                  <span
                    className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 text-[10px] font-bold mt-0.5 border ${
                      step.status === 'completed'
                        ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-300'
                        : step.status === 'running'
                          ? 'bg-cyan-500/20 border-cyan-300 text-[#00E5FF]'
                          : 'bg-[#04142B] border-cyan-500/25 text-[#6B87A8]'
                    }`}
                  >
                    {step.executionOrder}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div
                      className={`font-medium ${
                        step.status === 'pending' ? 'text-[#7E9AB8]' : 'text-white'
                      }`}
                    >
                      {step.label}
                    </div>
                    {step.summary && (
                      <div className="text-[11px] text-[#8FA8C8] mt-0.5 leading-snug">
                        {step.summary}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Security & Citation Policy Guardrail Card */}
          <section className="tl-card-subtle rounded-2xl p-4 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#5CF9FF]">
              <ShieldCheck className="w-4 h-4 text-[#00E5FF]" />
              <span>Evidence Integrity Guard Active</span>
            </div>
            <p className="text-xs text-[#8FA8C8] leading-relaxed">
              Every URL, domain provenance check, and uncertainty note is verified by the pipeline. Unverified links are never fabricated.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
};
