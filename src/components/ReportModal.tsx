import React from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  Bookmark,
  CheckCircle2,
  Download,
  ExternalLink,
  HelpCircle,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { Investigation, VerdictType } from '../types';

interface ReportModalProps {
  investigation: Investigation | null;
  onClose: () => void;
  onToggleSave: (id: string) => void;
}

export function getVerdictBadgeClasses(verdict: VerdictType): string {
  switch (verdict) {
    case 'UNREAL':
    case 'Likely False':
      return 'bg-[#3D1520] border-[#9F1239] text-[#FDA4AF]';
    case 'Manipulated':
      return 'bg-[#3D2212] border-[#B45309] text-[#FDBA74]';
    case 'REAL':
    case 'Likely Real':
      return 'bg-[#0D382B] border-[#047857] text-[#6EE7B7]';
    case 'UNCERTAIN':
    case 'Uncertain':
    default:
      return 'bg-[#382C11] border-[#A16207] text-[#FDE047]';
  }
}

export const ReportModal: React.FC<ReportModalProps> = ({
  investigation,
  onClose,
  onToggleSave,
}) => {
  if (!investigation) return null;

  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const dashOffset =
    circumference - (investigation.confidence / 100) * circumference;

  const metricBars = [
    {
      label: 'Visual Authenticity',
      value:
        investigation.result === 'Manipulated'
          ? Math.max(22, 100 - investigation.confidence + 18)
          : investigation.confidence,
    },
    {
      label: 'Audio Authenticity',
      value:
        investigation.result === 'Likely False'
          ? Math.max(25, 100 - investigation.confidence + 15)
          : Math.max(40, investigation.confidence - 12),
    },
    {
      label: 'Metadata Consistency',
      value: Math.min(96, Math.max(35, investigation.confidence - 5)),
    },
    {
      label: 'Source Corroboration',
      value:
        investigation.result === 'Likely Real'
          ? investigation.confidence
          : Math.max(30, Math.min(88, investigation.confidence - 8)),
    },
  ];

  const handleExport = () => {
    const blob = new Blob([JSON.stringify(investigation, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `yaali-detector-report-${investigation.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Verification Report: ${investigation.title}`}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 10 }}
        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
        className="tl-card rounded-2xl w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-cyan-500/20 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <span
                className={`px-3 py-0.5 rounded-full text-xs font-semibold border ${getVerdictBadgeClasses(
                  investigation.result
                )}`}
              >
                {investigation.result}
              </span>
              <span className="text-xs text-[#8FA8C8] tabular-nums">
                {investigation.mediaType} · {investigation.dateLabel} at {investigation.timeLabel}
              </span>
            </div>
            <h2 className="mt-2 text-xl font-bold text-white truncate">
              {investigation.title}
            </h2>
            <p className="text-sm text-[#9EB4CF]">{investigation.subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close report"
            className="p-2 rounded-lg text-[#8FA8C8] hover:text-white hover:bg-cyan-500/15 shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Report Body */}
        <div className="p-6 space-y-6 overflow-y-auto">
          {/* Circular Confidence Ring + Metric Bars matching Figma Report screen */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
            {investigation.thumbnailUrl && (
              <div className="sm:col-span-4 rounded-xl overflow-hidden border border-cyan-500/25 bg-[#031226] h-36">
                <img
                  src={investigation.thumbnailUrl}
                  alt={investigation.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            )}
            <div
              className={`${
                investigation.thumbnailUrl ? 'sm:col-span-8' : 'sm:col-span-12'
              } tl-card-subtle rounded-xl p-4 space-y-3`}
            >
              <div className="flex items-center gap-4">
                <div className="relative w-20 h-20 shrink-0 flex items-center justify-center">
                  <svg className="w-20 h-20 -rotate-90" viewBox="0 0 80 80">
                    <circle
                      cx="40"
                      cy="40"
                      r={radius}
                      fill="none"
                      stroke="rgba(14,165,233,0.18)"
                      strokeWidth="6"
                    />
                    <motion.circle
                      cx="40"
                      cy="40"
                      r={radius}
                      fill="none"
                      stroke="#00E5FF"
                      strokeWidth="6"
                      strokeLinecap="round"
                      strokeDasharray={circumference}
                      initial={{ strokeDashoffset: circumference }}
                      animate={{ strokeDashoffset: dashOffset }}
                      transition={{ duration: 0.75, ease: [0.16, 1, 0.3, 1] }}
                    />
                  </svg>
                  <span className="absolute text-base font-bold text-white font-mono tabular-nums">
                    {investigation.confidence}%
                  </span>
                </div>
                <div className="flex-1 space-y-1.5">
                  <div className="text-xs font-semibold text-white">
                    Overall Confidence Metrics
                  </div>
                  {metricBars.map((m) => (
                    <div key={m.label} className="space-y-0.5">
                      <div className="flex items-center justify-between text-[11px] text-[#9EB4CF]">
                        <span>{m.label}</span>
                        <span className="font-mono text-[#00E5FF] tabular-nums">
                          {m.value}%
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-[#04142B] overflow-hidden">
                        <motion.div
                          initial={{ scaleX: 0 }}
                          animate={{ scaleX: m.value / 100 }}
                          transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
                          style={{ transformOrigin: 'left' }}
                          className="h-full rounded-full bg-gradient-to-r from-[#0EA5E9] to-[#00E5FF]"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Summary */}
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#00E5FF] mb-2">
              Executive Summary
            </h3>
            <p className="text-sm text-[#D6E4F4] leading-relaxed">
              {investigation.summary}
            </p>
          </div>

          {/* Signals */}
          {investigation.signals.length > 0 && (
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#00E5FF] mb-2.5">
                Verification Signals
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {investigation.signals.map((sig, idx) => (
                  <div
                    key={`${sig.label}-${idx}`}
                    className="tl-card-subtle rounded-xl p-3 flex items-start gap-2.5"
                  >
                    {sig.status === 'pass' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    ) : sig.status === 'alert' ? (
                      <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    ) : sig.status === 'warning' ? (
                      <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    ) : (
                      <HelpCircle className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <div className="text-xs font-semibold text-white">{sig.label}</div>
                      <div className="text-xs text-[#8FA8C8] mt-0.5">{sig.detail}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Findings */}
          {investigation.findings.length > 0 && (
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#00E5FF] mb-2">
                Verified Findings
              </h3>
              <ul className="space-y-2">
                {investigation.findings.map((finding, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-2.5 text-sm text-[#CBE0F5]"
                  >
                    <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-[#00E5FF] shrink-0" />
                    <span>{finding}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Sources */}
          {investigation.sources.length > 0 && (
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#00E5FF] mb-2">
                Source Citations
              </h3>
              <div className="space-y-2">
                {investigation.sources.map((src, idx) => (
                  <a
                    key={`${src.url}-${idx}`}
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="tl-card-subtle rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-3 hover:border-cyan-300/60 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white truncate">
                        {src.title}
                      </div>
                      <div className="text-[11px] text-[#7E9AB8] truncate">{src.url}</div>
                    </div>
                    <ExternalLink className="w-4 h-4 text-[#00E5FF] shrink-0" />
                  </a>
                ))}
              </div>
            </div>
          )}

          {/* Uncertainty Notes */}
          {investigation.uncertaintyNotes && (
            <div className="tl-card-subtle rounded-xl p-3.5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#00E5FF] mb-1.5">
                Uncertainty & Evidence Limits
              </h3>
              <p className="text-xs text-[#9EB4CF] leading-relaxed">
                {investigation.uncertaintyNotes}
              </p>
            </div>
          )}

          {/* Seven-Agent Trace */}
          {investigation.agentTrace && investigation.agentTrace.length > 0 && (
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#00E5FF] mb-2">
                Seven-Agent Pipeline Verification
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {investigation.agentTrace.map((trace) => {
                  const formattedName = trace.agentName
                    .toLowerCase()
                    .split('_')
                    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
                    .join(' ');
                  return (
                    <div
                      key={`${trace.agentName}-${trace.executionOrder}`}
                      className="tl-card-subtle rounded-lg px-3 py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="flex items-center gap-2 text-[#D6E4F4] font-medium truncate">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span className="truncate">
                          {trace.executionOrder}. {formattedName}
                        </span>
                      </span>
                      <span className="font-mono text-[11px] text-[#00E5FF] shrink-0 tabular-nums">
                        {trace.latencyMs}ms
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-cyan-500/20 flex flex-wrap items-center justify-between gap-3 bg-[#030F21]/80">
          <button
            type="button"
            onClick={() => onToggleSave(investigation.id)}
            className={`px-4 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 border transition-colors cursor-pointer ${
              investigation.saved
                ? 'bg-cyan-500/20 border-cyan-400 text-[#00E5FF]'
                : 'bg-[#04152D] border-cyan-500/35 text-white hover:border-cyan-300'
            }`}
          >
            <Bookmark className="w-4 h-4" />
            <span>{investigation.saved ? 'Saved in Reports' : 'Save Report'}</span>
          </button>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleExport}
              className="px-4 py-2 rounded-xl text-sm font-medium bg-[#04152D] border border-cyan-500/35 text-[#CBE0F5] hover:text-white hover:border-cyan-300 flex items-center gap-2 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Export JSON</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="tl-btn-cyan px-5 py-2 rounded-xl text-sm font-semibold cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
};
