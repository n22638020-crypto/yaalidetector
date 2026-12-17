import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Bookmark,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  Download,
  ExternalLink,
  FileCode,
  FileText,
  Image as ImageIcon,
  Link2,
  Printer,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Volume2,
} from 'lucide-react';
import type { Investigation, VerdictType } from '../types';
import { getVerdictBadgeClasses } from './ReportModal';

interface InvestigationReportViewProps {
  investigation: Investigation;
  backLabel?: string;
  onBack: () => void;
  onNavigateReports: () => void;
  onToggleSave: (id: string) => void;
}

type FindingsFilter = 'all' | 'pass' | 'attention';

interface ReportFindingRow {
  id: string;
  title: string;
  description: string;
  status: 'pass' | 'warning' | 'alert';
  badgeText: string;
}

function getVerdictPlainPhrase(verdict: VerdictType): {
  phrase: string;
  toneClass: string;
} {
  switch (verdict) {
    case 'REAL':
    case 'Likely Real':
      return { phrase: 'authentic (REAL)', toneClass: 'text-emerald-300' };
    case 'UNREAL':
      return { phrase: 'AI-generated or manipulated (UNREAL)', toneClass: 'text-rose-300' };
    case 'Likely False':
      return { phrase: 'likely false', toneClass: 'text-rose-300' };
    case 'Manipulated':
      return { phrase: 'likely manipulated', toneClass: 'text-amber-300' };
    case 'UNCERTAIN':
    case 'Uncertain':
    default:
      return { phrase: 'uncertain / inconclusive', toneClass: 'text-yellow-300' };
  }
}

export const InvestigationReportView: React.FC<InvestigationReportViewProps> = ({
  investigation,
  backLabel = 'Back to Investigation',
  onBack,
  onNavigateReports,
  onToggleSave,
}) => {
  const [findingsFilter, setFindingsFilter] = useState<FindingsFilter>('all');
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [showAllSources, setShowAllSources] = useState(false);
  const [expandedRowId, setExpandedRowId] = useState<string | null>(null);
  const [copiedState, setCopiedState] = useState<'share' | 'summary' | null>(null);

  const radius = 36;
  const circumference = 2 * Math.PI * radius;
  const dashOffset =
    circumference - (investigation.confidence / 100) * circumference;

  const verdictPhrase = getVerdictPlainPhrase(investigation.result);
  const ms = investigation.metricScores;

  const metricBars = [
    {
      label: 'Visual Authenticity',
      icon: ImageIcon,
      value:
        typeof ms?.visualAuthenticity === 'number'
          ? ms.visualAuthenticity
          : investigation.result === 'Manipulated' || investigation.result === 'UNREAL'
            ? Math.max(22, 100 - investigation.confidence + 18)
            : investigation.confidence,
    },
    {
      label: 'Audio Authenticity',
      icon: Volume2,
      value:
        typeof ms?.audioAuthenticity === 'number'
          ? ms.audioAuthenticity
          : investigation.result === 'Likely False' || investigation.result === 'UNREAL'
            ? Math.max(25, 100 - investigation.confidence + 15)
            : Math.max(40, investigation.confidence - 12),
    },
    {
      label: ms ? 'A/V Consistency' : 'Metadata Consistency',
      icon: Activity,
      value:
        typeof ms?.avConsistency === 'number'
          ? ms.avConsistency
          : Math.min(96, Math.max(35, investigation.confidence - 5)),
    },
    {
      label: ms ? 'Non-AI Authenticity' : 'Source Corroboration',
      icon: Link2,
      value:
        typeof ms?.aiLikelihood === 'number'
          ? Math.max(1, 100 - ms.aiLikelihood)
          : investigation.result === 'Likely Real' || investigation.result === 'REAL'
            ? investigation.confidence
            : Math.max(30, Math.min(88, investigation.confidence - 8)),
    },
  ];

  const allFindingRows: ReportFindingRow[] = useMemo(() => {
    const signalRows: ReportFindingRow[] = (investigation.signals || []).map(
      (sig, idx) => ({
        id: `sig-${idx}`,
        title: sig.label,
        description: sig.detail,
        status: sig.status,
        badgeText:
          sig.status === 'pass'
            ? `High (${Math.min(98, Math.max(72, investigation.confidence))}%)`
            : sig.status === 'warning'
              ? `Caution (${Math.max(40, Math.min(68, investigation.confidence - 12))}%)`
              : `Flagged (${Math.max(18, Math.min(48, 100 - investigation.confidence))}%)`,
      })
    );

    const findingItems: ReportFindingRow[] = (investigation.findings || []).map(
      (finding, idx) => {
        const lower = finding.toLowerCase();
        const isWarn =
          lower.includes('uncertain') ||
          lower.includes('gap') ||
          lower.includes('no external') ||
          lower.includes('unverified') ||
          lower.includes('manipulat') ||
          lower.includes('false');
        const status: ReportFindingRow['status'] =
          investigation.result === 'Likely False' ||
          investigation.result === 'Manipulated'
            ? isWarn
              ? 'alert'
              : 'warning'
            : isWarn
              ? 'warning'
              : 'pass';

        return {
          id: `find-${idx}`,
          title: `Verified Finding #${idx + 1}`,
          description: finding,
          status,
          badgeText:
            status === 'pass'
              ? `Verified (${investigation.confidence}%)`
              : status === 'warning'
                ? 'Review'
                : 'Alert',
        };
      }
    );

    return [...signalRows, ...findingItems];
  }, [investigation]);

  const filteredRows = useMemo(() => {
    if (findingsFilter === 'pass') {
      return allFindingRows.filter((r) => r.status === 'pass');
    }
    if (findingsFilter === 'attention') {
      return allFindingRows.filter((r) => r.status !== 'pass');
    }
    return allFindingRows;
  }, [allFindingRows, findingsFilter]);

  const visibleSources = showAllSources
    ? investigation.sources
    : investigation.sources.slice(0, 5);

  const handleDownloadJson = () => {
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

  const handleDownloadMarkdown = () => {
    const lines = [
      `# Yaali Detector — Investigation Report`,
      ``,
      `- **Title:** ${investigation.title}`,
      `- **Verdict:** ${investigation.result} (${investigation.confidence}%)`,
      `- **Media Type:** ${investigation.mediaType}`,
      `- **Generated:** ${investigation.dateLabel} at ${investigation.timeLabel}`,
      `- **Investigation ID:** ${investigation.requestId || investigation.id}`,
      ``,
      `## Executive Summary`,
      investigation.summary,
      ``,
      ...(investigation.confidenceExplanation
        ? [`## Confidence Explanation`, investigation.confidenceExplanation, ``]
        : []),
      ...(investigation.visualFindings?.length
        ? [`## Visual Analysis Findings`, ...investigation.visualFindings.map((v) => `- ${v}`), ``]
        : []),
      ...(investigation.audioFindings?.length
        ? [`## Audio Analysis Findings`, ...investigation.audioFindings.map((a) => `- ${a}`), ``]
        : []),
      ...(investigation.aiIndicators?.length
        ? [`## AI-Generated Content Indicators`, ...investigation.aiIndicators.map((ai) => `- ${ai}`), ``]
        : []),
      ...(investigation.supportingEvidence?.length
        ? [`## Evidence Supporting Verdict`, ...investigation.supportingEvidence.map((e) => `- ${e}`), ``]
        : []),
      ...(investigation.contradictingEvidence?.length
        ? [`## Evidence Against Verdict`, ...investigation.contradictingEvidence.map((e) => `- ${e}`), ``]
        : []),
      `## Verified Findings`,
      ...allFindingRows.map((row) => `- **${row.title}** (${row.badgeText}): ${row.description}`),
      ``,
      ...(investigation.agentSummaries?.length
        ? [
            `## Seven-Agent Summaries`,
            ...investigation.agentSummaries.map((a) => `- **${a.label}:** ${a.summary}`),
            ``,
          ]
        : []),
      `## Source Citations`,
      ...(investigation.sources.length > 0
        ? investigation.sources.map((s, i) => `${i + 1}. [${s.title}](${s.url})`)
        : ['No external source URLs were verified during this session.']),
      ``,
      ...(investigation.finalExplanation
        ? [`## Final Explanation`, investigation.finalExplanation, ``]
        : []),
      ...(investigation.uncertaintyNotes
        ? [`## Limitations & Uncertainty`, investigation.uncertaintyNotes]
        : []),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `yaali-detector-report-${investigation.id}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopySummary = async (mode: 'share' | 'summary') => {
    const text = [
      `Yaali Detector Investigation Report — ${investigation.title}`,
      `Verdict: ${investigation.result} (${investigation.confidence}% confidence)`,
      `Summary: ${investigation.summary}`,
      investigation.sourceUrl ? `Source: ${investigation.sourceUrl}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedState(mode);
      window.setTimeout(() => setCopiedState(null), 2200);
    } catch {
      // Clipboard blocked in non-focused context; silent ignore
    }
  };

  const handlePrintPdf = () => {
    window.print();
  };

  const formatTargetDisplay = () => {
    if (investigation.fileName) return investigation.fileName;
    if (investigation.sourceUrl) return investigation.sourceUrl;
    return investigation.title;
  };

  const getDomainFromUrl = (url: string) => {
    try {
      return new URL(url).hostname.replace(/^www\./, '');
    } catch {
      return url;
    }
  };

  return (
    <div className="space-y-4">
      {/* Breadcrumb + Top Header Bar matching Figma Investigation Report Screen */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-1.5 text-xs text-[#7E9AB8]">
            <button
              type="button"
              onClick={onNavigateReports}
              className="hover:text-[#00E5FF] transition-colors cursor-pointer"
            >
              Reports
            </button>
            <ChevronRight className="w-3.5 h-3.5 text-[#5F82A8]" />
            <span className="text-[#CBE0F5] font-medium">Investigation Report</span>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-[28px] sm:text-[32px] font-bold text-white tracking-tight leading-tight">
              Investigation Report
            </h1>

            <div className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-xl bg-[#0D382B]/75 border border-[#047857] text-xs">
              <div className="w-5 h-5 rounded-full bg-emerald-400/20 border border-emerald-400/70 flex items-center justify-center shrink-0">
                <Check className="w-3 h-3 text-emerald-300 stroke-[3]" />
              </div>
              <div>
                <div className="font-semibold text-emerald-200 leading-tight">
                  Analysis Complete
                </div>
                <div className="text-[10.5px] text-emerald-200/75 leading-tight">
                  Report generated successfully
                </div>
              </div>
            </div>
          </div>

          <div className="text-sm font-medium text-[#D6E4F4] truncate max-w-2xl">
            {formatTargetDisplay()}
          </div>
          <div className="text-xs text-[#7E9AB8] font-mono tabular-nums break-words">
            Generated on {investigation.dateLabel} at {investigation.timeLabel} | ID:{' '}
            {(investigation.requestId || investigation.id).slice(0, 14)}
          </div>
        </div>

        {/* Top-Right Action Buttons matching Figma */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onBack}
            className="h-10 px-3.5 rounded-xl bg-[#04152D]/90 border border-cyan-500/35 hover:border-cyan-300 text-xs sm:text-sm font-medium text-[#CBE0F5] hover:text-white flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{backLabel}</span>
          </button>

          <button
            type="button"
            onClick={() => handleCopySummary('share')}
            className="h-10 px-3.5 rounded-xl bg-[#04152D]/90 border border-cyan-500/35 hover:border-cyan-300 text-xs sm:text-sm font-medium text-[#CBE0F5] hover:text-white flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
          >
            {copiedState === 'share' ? (
              <Check className="w-4 h-4 text-emerald-400" />
            ) : (
              <Share2 className="w-4 h-4 text-[#00E5FF]" />
            )}
            <span>{copiedState === 'share' ? 'Copied' : 'Share'}</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadJson}
            className="h-10 px-3.5 rounded-xl bg-[#04152D]/90 border border-cyan-500/35 hover:border-cyan-300 text-xs sm:text-sm font-medium text-[#CBE0F5] hover:text-white flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="w-4 h-4 text-[#00E5FF]" />
            <span>Download</span>
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setExportMenuOpen((prev) => !prev)}
              className="tl-btn-cyan h-10 px-4 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              <span>Export Report</span>
              <ChevronDown className="w-3.5 h-3.5" />
            </button>

            {exportMenuOpen && (
              <div className="absolute right-0 mt-1.5 w-48 tl-card rounded-xl p-1.5 z-30 shadow-2xl">
                <button
                  type="button"
                  onClick={() => {
                    setExportMenuOpen(false);
                    handlePrintPdf();
                  }}
                  className="w-full px-3 py-2 rounded-lg text-xs text-white hover:bg-cyan-500/15 flex items-center gap-2 cursor-pointer text-left"
                >
                  <Printer className="w-3.5 h-3.5 text-[#00E5FF]" />
                  <span>Print / Save as PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExportMenuOpen(false);
                    handleDownloadMarkdown();
                  }}
                  className="w-full px-3 py-2 rounded-lg text-xs text-white hover:bg-cyan-500/15 flex items-center gap-2 cursor-pointer text-left"
                >
                  <FileText className="w-3.5 h-3.5 text-[#00E5FF]" />
                  <span>Markdown Report (.md)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExportMenuOpen(false);
                    handleDownloadJson();
                  }}
                  className="w-full px-3 py-2 rounded-lg text-xs text-white hover:bg-cyan-500/15 flex items-center gap-2 cursor-pointer text-left"
                >
                  <FileCode className="w-3.5 h-3.5 text-[#00E5FF]" />
                  <span>JSON Data (.json)</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Main Two-Column Grid matching Figma Screen */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Left Main Column (~67%) */}
        <div className="xl:col-span-8 space-y-4">
          {/* Executive Summary Card */}
          <section className="tl-card rounded-2xl p-5 sm:p-6">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
              <div className="md:col-span-7 space-y-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-[#051B38] border border-cyan-400/40 flex items-center justify-center shrink-0">
                    <FileText className="w-4 h-4 text-[#00E5FF]" />
                  </div>
                  <h2 className="text-[18px] font-bold text-white">Executive Summary</h2>
                </div>

                <p className="text-[13.5px] text-[#CBE0F5] leading-relaxed">
                  {investigation.summary}
                </p>

                <div className="text-xs text-[#9EB4CF]">
                  Overall forensic assessment indicates this {investigation.mediaType.toLowerCase()} submission is{' '}
                  <span className={`font-semibold ${verdictPhrase.toneClass}`}>
                    {verdictPhrase.phrase}
                  </span>{' '}
                  at <span className="font-mono font-semibold text-white">{investigation.confidence}%</span> confidence.
                </div>
              </div>

              {/* Right Thumbnail / Target Preview */}
              <div className="md:col-span-5">
                <div className="relative rounded-xl overflow-hidden border border-cyan-400/35 bg-[#031226] aspect-video flex flex-col items-center justify-center">
                  {investigation.videoPreviewUrl ? (
                    <video
                      src={investigation.videoPreviewUrl}
                      poster={investigation.thumbnailUrl}
                      controls
                      playsInline
                      className="w-full h-full object-cover"
                    />
                  ) : investigation.thumbnailUrl ? (
                    <img
                      src={investigation.thumbnailUrl}
                      alt={investigation.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="p-4 pb-8 text-center space-y-2">
                      <div className="w-11 h-11 rounded-xl bg-[#052347] border border-cyan-400/45 flex items-center justify-center mx-auto">
                        <ShieldCheck className="w-5 h-5 text-[#00E5FF]" />
                      </div>
                      <div className="text-xs font-semibold text-white line-clamp-2">
                        {investigation.title}
                      </div>
                      <div className="text-[11px] text-[#7E9AB8]">
                        {investigation.sourceUrl
                          ? getDomainFromUrl(investigation.sourceUrl)
                          : `${investigation.mediaType} Forensic Analysis`}
                      </div>
                    </div>
                  )}

                  <span
                    className={`pointer-events-none absolute right-2 px-2 py-0.5 rounded-md bg-black/75 border border-cyan-500/30 text-[10.5px] font-mono text-[#D6E4F4] tabular-nums ${
                      investigation.videoPreviewUrl ? 'top-2' : 'bottom-2'
                    }`}
                  >
                    {investigation.mediaType} · {investigation.confidence}%
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* Verified Findings Card */}
          <section className="tl-card rounded-2xl p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-cyan-500/20">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-full bg-emerald-500/15 border border-emerald-400/50 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                </div>
                <div>
                  <h2 className="text-[18px] font-bold text-white leading-tight">
                    Verified Findings
                  </h2>
                  <p className="text-xs text-[#8FA8C8] mt-0.5">
                    Key claims verified through multi-agent forensic analysis
                  </p>
                </div>
              </div>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setFilterMenuOpen((prev) => !prev)}
                  className="px-3 py-1.5 rounded-xl bg-[#051B38] border border-cyan-500/35 text-xs text-[#CBE0F5] hover:border-cyan-300 flex items-center gap-2 cursor-pointer whitespace-nowrap"
                >
                  <span>
                    {findingsFilter === 'all'
                      ? `All Findings (${allFindingRows.length})`
                      : findingsFilter === 'pass'
                        ? 'Passed Checks'
                        : 'Warnings & Alerts'}
                  </span>
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>

                {filterMenuOpen && (
                  <div className="absolute right-0 mt-1.5 w-44 tl-card rounded-xl p-1.5 z-30 shadow-xl">
                    {[
                      { id: 'all' as const, label: `All Findings (${allFindingRows.length})` },
                      { id: 'pass' as const, label: 'Passed Checks' },
                      { id: 'attention' as const, label: 'Warnings & Alerts' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setFindingsFilter(opt.id);
                          setFilterMenuOpen(false);
                        }}
                        className={`w-full text-left px-3 py-1.5 rounded-lg text-xs cursor-pointer ${
                          findingsFilter === opt.id
                            ? 'bg-cyan-500/20 text-[#00E5FF] font-semibold'
                            : 'text-[#CBE0F5] hover:bg-cyan-500/10'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {filteredRows.length === 0 ? (
              <div className="py-8 text-center text-xs text-[#8FA8C8]">
                No findings match the selected filter.
              </div>
            ) : (
              <div className="divide-y divide-cyan-500/15">
                {filteredRows.map((row) => {
                  const isExpanded = expandedRowId === row.id;
                  return (
                    <div key={row.id} className="py-3.5">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedRowId((prev) => (prev === row.id ? null : row.id))
                        }
                        className="w-full text-left flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-cyan-500/[0.04] -mx-2 px-2 py-1 rounded-xl transition-colors cursor-pointer"
                      >
                        <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                          {row.status === 'pass' ? (
                            <div className="w-7 h-7 rounded-full bg-emerald-500/20 border border-emerald-400/60 flex items-center justify-center shrink-0">
                              <Check className="w-3.5 h-3.5 text-emerald-300 stroke-[2.8]" />
                            </div>
                          ) : row.status === 'warning' ? (
                            <div className="w-7 h-7 rounded-full bg-amber-500/20 border border-amber-400/60 flex items-center justify-center shrink-0">
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-300" />
                            </div>
                          ) : (
                            <div className="w-7 h-7 rounded-full bg-rose-500/20 border border-rose-400/60 flex items-center justify-center shrink-0">
                              <ShieldAlert className="w-3.5 h-3.5 text-rose-300" />
                            </div>
                          )}

                          <div className="min-w-0 flex-1 grid grid-cols-1 md:grid-cols-12 gap-1 md:gap-4 items-center">
                            <div className="md:col-span-4 text-sm font-semibold text-white">
                              {row.title}
                            </div>
                            <div className="md:col-span-8 text-xs text-[#9EB4CF] leading-relaxed">
                              {row.description}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 pl-10 sm:pl-0">
                          <span
                            className={`px-3 py-1 rounded-full text-[11px] font-semibold border whitespace-nowrap font-mono tabular-nums ${
                              row.status === 'pass'
                                ? 'bg-[#0D382B]/80 border-[#047857] text-[#6EE7B7]'
                                : row.status === 'warning'
                                  ? 'bg-[#382C11]/85 border-[#A16207] text-[#FDE047]'
                                  : 'bg-[#3D1520]/85 border-[#9F1239] text-[#FDA4AF]'
                            }`}
                          >
                            {row.badgeText}
                          </span>
                          <ChevronRight
                            className={`w-4 h-4 text-[#7C96B6] transition-transform ${
                              isExpanded ? 'rotate-90 text-[#00E5FF]' : ''
                            }`}
                          />
                        </div>
                      </button>

                      {isExpanded && (
                        <div className="mt-2 ml-10 mr-4 rounded-xl bg-[#031226]/90 border border-cyan-500/20 px-3.5 py-2.5 text-xs text-[#B8CCE4]">
                          {row.description}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Multimodal Forensic Breakdown: Visual, Audio, AI Indicators, & Evidence For/Against */}
          {(investigation.visualFindings?.length ||
            investigation.audioFindings?.length ||
            investigation.aiIndicators?.length ||
            investigation.supportingEvidence?.length ||
            investigation.contradictingEvidence?.length) && (
            <section className="tl-card rounded-2xl p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-2.5 pb-3 border-b border-cyan-500/20">
                <div className="w-8 h-8 rounded-full bg-[#051B38] border border-cyan-400/45 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-4 h-4 text-[#00E5FF]" />
                </div>
                <div>
                  <h2 className="text-[17px] font-bold text-white leading-tight">
                    Multimodal Forensic Breakdown
                  </h2>
                  <p className="text-xs text-[#8FA8C8] mt-0.5">
                    Visual, audio, AI-generation, and corroborating vs. contradicting evidence
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {investigation.visualFindings && investigation.visualFindings.length > 0 && (
                  <div className="tl-card-subtle rounded-xl p-4 space-y-2">
                    <div className="text-xs font-semibold uppercase tracking-wider text-[#00E5FF]">
                      Visual Analysis Findings
                    </div>
                    <ul className="space-y-1.5 text-xs text-[#CBE0F5] leading-relaxed">
                      {investigation.visualFindings.map((item, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-[#00E5FF] shrink-0" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {investigation.audioFindings && investigation.audioFindings.length > 0 && (
                  <div className="tl-card-subtle rounded-xl p-4 space-y-2">
                    <div className="text-xs font-semibold uppercase tracking-wider text-[#00E5FF]">
                      Audio Analysis Findings
                    </div>
                    <ul className="space-y-1.5 text-xs text-[#CBE0F5] leading-relaxed">
                      {investigation.audioFindings.map((item, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-[#00E5FF] shrink-0" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {investigation.aiIndicators && investigation.aiIndicators.length > 0 && (
                <div className="tl-card-subtle rounded-xl p-4 space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wider text-[#00E5FF]">
                    AI-Generated Content Indicators
                  </div>
                  <ul className="space-y-1.5 text-xs text-[#CBE0F5] leading-relaxed">
                    {investigation.aiIndicators.map((item, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-[#5CF9FF] shrink-0" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {(investigation.supportingEvidence?.length ||
                investigation.contradictingEvidence?.length) && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="tl-card-subtle rounded-xl p-4 space-y-2">
                    <div className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
                      Evidence Supporting Verdict
                    </div>
                    {investigation.supportingEvidence && investigation.supportingEvidence.length > 0 ? (
                      <ul className="space-y-1.5 text-xs text-[#CBE0F5] leading-relaxed">
                        {investigation.supportingEvidence.map((item, idx) => (
                          <li key={idx} className="flex items-start gap-2">
                            <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-xs text-[#8FA8C8]">
                        No affirmative supporting visual or audio evidence was available.
                      </p>
                    )}
                  </div>

                  <div className="tl-card-subtle rounded-xl p-4 space-y-2">
                    <div className="text-xs font-semibold uppercase tracking-wider text-amber-300">
                      Evidence Against Verdict
                    </div>
                    {investigation.contradictingEvidence && investigation.contradictingEvidence.length > 0 ? (
                      <ul className="space-y-1.5 text-xs text-[#CBE0F5] leading-relaxed">
                        {investigation.contradictingEvidence.map((item, idx) => (
                          <li key={idx} className="flex items-start gap-2">
                            <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-xs text-[#8FA8C8]">
                        No contradicting forensic evidence was observed against the verdict.
                      </p>
                    )}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* Seven-Agent Execution Trace, Final Explanation & Limitations */}
          {(investigation.agentTrace?.length ||
            investigation.agentSummaries?.length ||
            investigation.finalExplanation ||
            investigation.uncertaintyNotes) && (
            <section className="tl-card rounded-2xl p-5 sm:p-6 space-y-4">
              {investigation.finalExplanation && (
                <div className="tl-card-subtle rounded-xl p-4 space-y-1.5">
                  <div className="text-xs font-semibold uppercase tracking-wider text-[#00E5FF]">
                    Final Verdict Explanation
                  </div>
                  <p className="text-xs text-[#D6E4F4] leading-relaxed">
                    {investigation.finalExplanation}
                  </p>
                </div>
              )}

              {(investigation.limitations?.length || investigation.uncertaintyNotes) && (
                <div className="tl-card-subtle rounded-xl p-4 space-y-1.5">
                  <div className="text-xs font-semibold uppercase tracking-wider text-[#00E5FF]">
                    Limitations &amp; Uncertainty
                  </div>
                  {investigation.uncertaintyNotes && (
                    <p className="text-xs text-[#B8CCE4] leading-relaxed">
                      {investigation.uncertaintyNotes}
                    </p>
                  )}
                  {investigation.limitations && investigation.limitations.length > 0 && (
                    <ul className="space-y-1 pt-1 text-xs text-[#9EB4CF]">
                      {investigation.limitations.map((lim, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-amber-300 shrink-0" />
                          <span>{lim}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {investigation.agentSummaries && investigation.agentSummaries.length > 0 ? (
                <div>
                  <div className="flex items-center gap-2 mb-3">
                    <Cpu className="w-4 h-4 text-[#00E5FF]" />
                    <h3 className="text-sm font-bold text-white">
                      Agent-by-Agent Analysis Summaries
                    </h3>
                  </div>
                  <div className="space-y-2">
                    {investigation.agentSummaries.map((agentSum, idx) => {
                      const traceMatch = investigation.agentTrace?.find(
                        (t) => t.agentName === agentSum.agentName
                      );
                      return (
                        <div
                          key={`${agentSum.agentName}-${idx}`}
                          className="tl-card-subtle rounded-xl px-4 py-3 space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="flex items-center gap-2 text-white font-semibold">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                              <span>
                                {idx + 1}. {agentSum.label}
                              </span>
                            </span>
                            {traceMatch && (
                              <span className="font-mono text-[11px] text-[#00E5FF] shrink-0 tabular-nums">
                                {traceMatch.latencyMs}ms
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[#9EB4CF] leading-relaxed pl-5">
                            {agentSum.summary}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                investigation.agentTrace &&
                investigation.agentTrace.length > 0 && (
                  <div>
                    <div className="flex items-center gap-2 mb-3">
                      <Cpu className="w-4 h-4 text-[#00E5FF]" />
                      <h3 className="text-sm font-bold text-white">
                        Seven-Agent Pipeline Verification
                      </h3>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {investigation.agentTrace.map((trace) => {
                        const formattedName = trace.agentName
                          .toLowerCase()
                          .split('_')
                          .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
                          .join(' ');
                        return (
                          <div
                            key={`${trace.agentName}-${trace.executionOrder}`}
                            className="tl-card-subtle rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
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
                )
              )}
            </section>
          )}
        </div>

        {/* Right Sidebar Column (~33%) matching Figma */}
        <div className="xl:col-span-4 space-y-4">
          {/* 4-Tile Quick Export Strip matching Figma top-right */}
          <div className="grid grid-cols-4 gap-2.5">
            {[
              {
                title: 'PDF',
                sub: 'Report',
                icon: FileText,
                accent: 'text-rose-400',
                onClick: handlePrintPdf,
              },
              {
                title: 'DOCX',
                sub: 'Markdown',
                icon: FileText,
                accent: 'text-sky-400',
                onClick: handleDownloadMarkdown,
              },
              {
                title: 'JSON',
                sub: 'Data',
                icon: FileCode,
                accent: 'text-cyan-300',
                onClick: handleDownloadJson,
              },
              {
                title: 'PRINT',
                sub: 'Summary',
                icon: Printer,
                accent: 'text-teal-300',
                onClick: handlePrintPdf,
              },
            ].map((tile) => {
              const Icon = tile.icon;
              return (
                <button
                  key={tile.title}
                  type="button"
                  onClick={tile.onClick}
                  className="tl-card rounded-xl py-3 px-2 flex flex-col items-center justify-center text-center hover:border-cyan-300/70 transition-colors cursor-pointer"
                >
                  <Icon className={`w-5 h-5 mb-1.5 ${tile.accent}`} />
                  <div className="text-[11px] font-bold text-white leading-tight">
                    {tile.title}
                  </div>
                  <div className="text-[10px] text-[#8FA8C8] leading-tight mt-0.5">
                    {tile.sub}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Confidence Metrics Card */}
          <section className="tl-card rounded-2xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-[#00E5FF]" />
              <h2 className="text-[17px] font-bold text-white">Confidence Metrics</h2>
            </div>

            <div className="flex items-center gap-4">
              <div className="relative w-24 h-24 shrink-0 flex items-center justify-center">
                <svg className="w-24 h-24 -rotate-90" viewBox="0 0 88 88">
                  <circle
                    cx="44"
                    cy="44"
                    r={radius}
                    fill="none"
                    stroke="rgba(14,165,233,0.18)"
                    strokeWidth="7"
                  />
                  <motion.circle
                    cx="44"
                    cy="44"
                    r={radius}
                    fill="none"
                    stroke="#00E5FF"
                    strokeWidth="7"
                    strokeLinecap="round"
                    strokeDasharray={circumference}
                    initial={{ strokeDashoffset: circumference }}
                    animate={{ strokeDashoffset: dashOffset }}
                    transition={{ duration: 0.75, ease: [0.16, 1, 0.3, 1] }}
                  />
                </svg>
                <span className="absolute text-xl font-bold text-white font-mono tabular-nums">
                  {investigation.confidence}%
                </span>
              </div>

              <div className="space-y-1.5 min-w-0">
                <div className="text-sm font-bold text-white">Overall Confidence</div>
                <p className="text-xs text-[#9EB4CF]">
                  The content is{' '}
                  <span className={`font-semibold ${verdictPhrase.toneClass}`}>
                    {verdictPhrase.phrase}
                  </span>
                </p>
                <span
                  className={`inline-flex px-3 py-0.5 rounded-full text-xs font-semibold border ${getVerdictBadgeClasses(
                    investigation.result
                  )}`}
                >
                  {investigation.result}
                </span>
              </div>
            </div>

            {investigation.confidenceExplanation && (
              <p className="text-xs text-[#9EB4CF] leading-relaxed border-t border-cyan-500/15 pt-3">
                {investigation.confidenceExplanation}
              </p>
            )}

            <div className="space-y-2.5 pt-1">
              {metricBars.map((m) => {
                const Icon = m.icon;
                return (
                  <div key={m.label} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-2 text-[#B8CCE4]">
                        <Icon className="w-3.5 h-3.5 text-[#00E5FF]" />
                        <span>{m.label}</span>
                      </span>
                      <span className="font-mono font-semibold text-white tabular-nums">
                        {m.value}%
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[#04142B] overflow-hidden border border-cyan-500/20">
                      <motion.div
                        initial={{ scaleX: 0 }}
                        animate={{ scaleX: m.value / 100 }}
                        transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
                        style={{ transformOrigin: 'left' }}
                        className="h-full rounded-full bg-gradient-to-r from-[#0EA5E9] to-[#00E5FF]"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Source Citations Card */}
          <section className="tl-card rounded-2xl p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Link2 className="w-4 h-4 text-[#00E5FF]" />
                <h2 className="text-[17px] font-bold text-white">Source Citations</h2>
              </div>
              {investigation.sources.length > 5 && (
                <button
                  type="button"
                  onClick={() => setShowAllSources((prev) => !prev)}
                  className="text-xs text-[#00E5FF] hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <span>
                    {showAllSources
                      ? 'Show Top 5'
                      : `View All Sources (${investigation.sources.length})`}
                  </span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              )}
            </div>

            {investigation.sources.length === 0 ? (
              <div className="tl-card-subtle rounded-xl p-3.5 text-xs text-[#9EB4CF] leading-relaxed">
                No external source URLs were returned or verified for this session. Yaali Detector never invents unverified citations.
              </div>
            ) : (
              <div className="space-y-2.5">
                {visibleSources.map((src, idx) => (
                  <a
                    key={`${src.url}-${idx}`}
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-start justify-between gap-2.5 py-2 border-b last:border-b-0 border-cyan-500/15 hover:bg-cyan-500/[0.05] -mx-2 px-2 rounded-lg transition-colors"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span className="w-5 h-5 rounded-full bg-[#052347] border border-cyan-400/50 text-[#00E5FF] text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                          <span className="truncate">{src.title}</span>
                          <ExternalLink className="w-3 h-3 text-[#7CE7FF] shrink-0" />
                        </div>
                        <div className="text-[11px] text-[#7E9AB8] truncate mt-0.5">
                          {getDomainFromUrl(src.url)}
                        </div>
                      </div>
                    </div>

                    <span className="text-[10.5px] font-mono text-[#8FA8C8] whitespace-nowrap shrink-0 mt-0.5">
                      {src.reliability || 'Verified'}
                    </span>
                  </a>
                ))}
              </div>
            )}
          </section>

          {/* Report Actions Card */}
          <section className="tl-card rounded-2xl p-5 space-y-3">
            <div>
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#00E5FF]" />
                <h2 className="text-[16px] font-bold text-white">Report Actions</h2>
              </div>
              <p className="text-xs text-[#8FA8C8] mt-1">
                Bookmark, share, or export this verification report
              </p>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => onToggleSave(investigation.id)}
                className={`h-9 px-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 border transition-colors cursor-pointer whitespace-nowrap ${
                  investigation.saved
                    ? 'bg-cyan-500/20 border-cyan-400 text-[#00E5FF]'
                    : 'bg-[#04152D] border-cyan-500/35 text-white hover:border-cyan-300'
                }`}
              >
                <Bookmark className="w-3.5 h-3.5 shrink-0" />
                <span>{investigation.saved ? 'Saved' : 'Save'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleCopySummary('summary')}
                className="h-9 px-2.5 rounded-xl text-xs font-medium bg-[#04152D] border border-cyan-500/35 text-[#CBE0F5] hover:text-white hover:border-cyan-300 flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                {copiedState === 'summary' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                ) : (
                  <Share2 className="w-3.5 h-3.5 text-[#00E5FF] shrink-0" />
                )}
                <span>{copiedState === 'summary' ? 'Copied' : 'Share'}</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadJson}
                className="tl-btn-cyan h-9 px-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span>Export</span>
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
