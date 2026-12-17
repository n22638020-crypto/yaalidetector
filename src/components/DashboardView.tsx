import React, { useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Bookmark,
  Check,
  CheckCircle2,
  Clock,
  Cpu,
  FileText,
  Image as ImageIcon,
  MoreVertical,
  Search,
  Settings,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import type {
  ActivityItem,
  Investigation,
  StatsTimeframe,
  WorkspaceTab,
} from '../types';
import { computeDashboardStats, filterInvestigations } from '../utils/truthlens';
import { HolographicEarth } from './HolographicEarth';
import { getVerdictBadgeClasses } from './ReportModal';

interface DashboardViewProps {
  investigations: Investigation[];
  activities: ActivityItem[];
  searchQuery: string;
  onStartInvestigation: (initialMode?: 'url' | 'upload', toolFocus?: string) => void;
  onNavigateTab: (tab: WorkspaceTab) => void;
  onOpenReport: (investigation: Investigation) => void;
  onToggleSave: (id: string) => void;
  onDeleteInvestigation: (id: string) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  investigations,
  activities,
  searchQuery,
  onStartInvestigation,
  onNavigateTab,
  onOpenReport,
  onToggleSave,
  onDeleteInvestigation,
}) => {
  const [timeframe, setTimeframe] = useState<StatsTimeframe>('Last 30 days');
  const [timeframeMenuOpen, setTimeframeMenuOpen] = useState(false);
  const [openRowMenuId, setOpenRowMenuId] = useState<string | null>(null);

  const stats = computeDashboardStats(investigations, timeframe);
  const filteredInvestigations = filterInvestigations(investigations, searchQuery).slice(0, 5);

  const toolCards = [
    {
      title: 'Media Verification',
      description: 'Analyze images, videos, and audio for authenticity.',
      icon: Search,
      mode: 'url' as const,
    },
    {
      title: 'Deepfake Detection',
      description: 'Detect AI-generated and manipulated content.',
      icon: Cpu,
      mode: 'upload' as const,
    },
    {
      title: 'Source Analysis',
      description: 'Trace claims, find sources, and assess credibility.',
      icon: FileText,
      mode: 'url' as const,
    },
    {
      title: 'AI Insights',
      description: 'Get clear, unbiased summaries and risk analysis.',
      icon: BarChart3,
      mode: 'url' as const,
    },
  ];

  const renderActivityIcon = (kind: ActivityItem['kind']) => {
    switch (kind) {
      case 'completed':
        return (
          <div className="w-8 h-8 rounded-full bg-emerald-500/20 border border-emerald-400/50 flex items-center justify-center shrink-0">
            <Check className="w-4 h-4 text-emerald-400" />
          </div>
        );
      case 'deepfake':
        return (
          <div className="w-8 h-8 rounded-full bg-amber-500/20 border border-amber-400/50 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-4 h-4 text-amber-400" />
          </div>
        );
      case 'uploaded':
        return (
          <div className="w-8 h-8 rounded-full bg-cyan-500/20 border border-cyan-400/50 flex items-center justify-center shrink-0">
            <Upload className="w-4 h-4 text-cyan-300" />
          </div>
        );
      case 'saved':
        return (
          <div className="w-8 h-8 rounded-full bg-sky-500/20 border border-sky-400/50 flex items-center justify-center shrink-0">
            <Bookmark className="w-4 h-4 text-sky-300" />
          </div>
        );
      case 'settings':
      default:
        return (
          <div className="w-8 h-8 rounded-full bg-slate-500/20 border border-slate-400/40 flex items-center justify-center shrink-0">
            <Settings className="w-4 h-4 text-slate-300" />
          </div>
        );
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
      {/* Left Main Column (~68%) */}
      <div className="xl:col-span-8 space-y-4">
        {/* Hero Banner Card matching Figma Screen 4 */}
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
          className="tl-card rounded-2xl p-5 sm:p-6 relative overflow-hidden"
        >
          {/* Ambient starry constellation & radial aura behind hero content */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-10 top-1/2 -translate-y-1/2 w-[380px] h-[320px] rounded-full opacity-50"
            style={{
              background:
                'radial-gradient(circle, rgba(0, 229, 255, 0.24) 0%, rgba(4, 18, 42, 0) 70%)',
            }}
          />
          <svg
            aria-hidden="true"
            viewBox="0 0 760 240"
            className="pointer-events-none absolute inset-0 w-full h-full opacity-45"
            fill="none"
          >
            <path
              d="M420 42 L515 76 L595 36 L665 112 L575 182 L475 155 Z"
              stroke="rgba(56, 232, 255, 0.22)"
              strokeWidth="0.9"
              strokeDasharray="3 4"
            />
            {[
              [120, 32],
              [285, 24],
              [420, 42],
              [515, 76],
              [595, 36],
              [665, 112],
              [575, 182],
              [475, 155],
              [370, 198],
              [690, 44],
            ].map(([cx, cy], idx) => (
              <circle
                key={idx}
                cx={cx}
                cy={cy}
                r={idx % 3 === 0 ? '2' : '1.3'}
                fill="#5CF9FF"
                className="animate-tl-pulse-node"
                style={{ animationDelay: `${idx * 0.28}s` }}
              />
            ))}
          </svg>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center relative z-10">
            <div className="md:col-span-6 space-y-3">
              <div className="text-[11px] font-semibold tracking-[0.18em] text-[#7CE7FF] uppercase">
                YAALI DETECTOR
              </div>
              <h1 className="text-[26px] sm:text-[31px] font-bold tracking-tight leading-[1.12] text-balance">
                <span className="text-white block">Verify the story.</span>
                <span className="text-[#00E5FF] block">Examine the media.</span>
              </h1>
              <p className="text-[13px] text-[#A2B8D3] leading-relaxed max-w-[380px]">
                Use the power of AI to detect deepfakes, analyze media, check sources, and uncover the truth behind what you see.
              </p>

              <div className="pt-1 flex flex-wrap sm:flex-nowrap items-center gap-2">
                <motion.button
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.98 }}
                  type="button"
                  onClick={() => onStartInvestigation('url')}
                  className="tl-btn-cyan h-10 px-3.5 rounded-xl font-semibold text-[12.5px] flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Search className="w-3.5 h-3.5" />
                  <span>Start a new investigation</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </motion.button>
                <motion.button
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.98 }}
                  type="button"
                  onClick={() => onStartInvestigation('upload')}
                  className="h-10 px-3.5 rounded-xl bg-[#041832]/85 border border-cyan-400/45 hover:border-cyan-300 hover:bg-[#082449] text-white font-medium text-[12.5px] flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Upload className="w-3.5 h-3.5 text-[#00E5FF]" />
                  <span>Upload media</span>
                  <ArrowRight className="w-3.5 h-3.5 text-[#00E5FF]" />
                </motion.button>
              </div>
            </div>

            {/* Right Animated Figma Holographic Earth + Orbital Media Chips */}
            <div className="md:col-span-6 relative flex items-center justify-center md:justify-end gap-2 min-h-[228px]">
              <div className="relative w-[252px] h-[226px] flex items-center justify-center shrink-0">
                {/* Ambient outer radar halo */}
                <div
                  aria-hidden="true"
                  className="animate-tl-radar absolute w-[178px] h-[178px] rounded-full border border-[#00E5FF]/35 pointer-events-none"
                />

                {/* Animated 3D dot-matrix & orbital network Earth */}
                <HolographicEarth />

                {/* Connected network SVG triangle linking floating media chips */}
                <svg
                  aria-hidden="true"
                  viewBox="0 0 252 226"
                  className="pointer-events-none absolute inset-0 w-full h-full"
                  fill="none"
                >
                  <path
                    d="M62 52 L198 110 L76 172 Z"
                    stroke="rgba(56, 232, 255, 0.34)"
                    strokeWidth="1"
                    strokeDasharray="3 4"
                  />
                  <circle cx="62" cy="52" r="2" fill="#5CF9FF" />
                  <circle cx="198" cy="110" r="2" fill="#5CF9FF" />
                  <circle cx="76" cy="172" r="2" fill="#5CF9FF" />
                </svg>

                {/* Floating holographic media chips positioned on the Figma globe */}
                <div className="animate-tl-float absolute top-8 left-7 -rotate-3 w-11 h-8 rounded-lg bg-[#05244A]/92 border border-cyan-300/70 flex items-center justify-center shadow-[0_0_20px_rgba(0,229,255,0.36)]">
                  <ImageIcon className="w-4 h-4 text-[#5CF9FF]" />
                </div>
                <div
                  className="animate-tl-float absolute top-[48%] right-5 -translate-y-1/2 rotate-2 w-11 h-8 rounded-lg bg-[#05244A]/92 border border-cyan-300/70 flex items-center justify-center shadow-[0_0_20px_rgba(0,229,255,0.36)]"
                  style={{ animationDelay: '0.8s' }}
                >
                  <div className="w-4 h-4 rounded-full border border-cyan-300 flex items-center justify-center text-[8px] text-white pl-0.5">
                    ▶
                  </div>
                </div>
                <div
                  className="animate-tl-float absolute bottom-7 left-10 rotate-2 w-10 h-9 rounded-lg bg-[#05244A]/92 border border-cyan-300/70 flex items-center justify-center shadow-[0_0_20px_rgba(0,229,255,0.36)]"
                  style={{ animationDelay: '1.5s' }}
                >
                  <FileText className="w-4 h-4 text-[#5CF9FF]" />
                </div>
              </div>

              {/* Right micro-labels matching Figma */}
              <div className="hidden sm:flex flex-col justify-between h-[196px] text-[9px] font-medium tracking-wider text-[#8AB0D4] text-right shrink-0">
                <div className="space-y-2.5">
                  <div>REAL<br />MEDIA</div>
                  <div>DEEPFAKE<br />DETECTION</div>
                  <div>SOURCE<br />ANALYSIS</div>
                  <div>TRUTH<br />INSIGHTS</div>
                </div>
                <div className="text-[8px] text-[#668AB0] pt-2 leading-tight">
                  A CLEARER TOMORROW<br />THROUGH HIGHER TRUTH.
                </div>
              </div>
            </div>
          </div>
        </motion.section>

        {/* Powerful AI Tools for a Clearer Tomorrow */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-[18px] font-bold text-white tracking-tight">
              Powerful AI Tools for a Clearer Tomorrow
            </h2>
            <button
              type="button"
              onClick={() => onStartInvestigation('url')}
              className="text-[13px] font-medium text-[#9EB4CF] hover:text-[#00E5FF] flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>View all tools</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {toolCards.map((tool, idx) => {
              const Icon = tool.icon;
              return (
                <motion.button
                  key={tool.title}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.3, delay: 0.06 + idx * 0.05 }}
                  whileHover={{ y: -2 }}
                  whileTap={{ scale: 0.985 }}
                  type="button"
                  onClick={() => onStartInvestigation(tool.mode, tool.title)}
                  className="tl-card-subtle rounded-2xl p-4 text-left hover:border-cyan-300/65 hover:bg-[#072042]/80 transition-colors group cursor-pointer relative overflow-hidden"
                >
                  {/* Subtle neural constellation backdrop matching Figma tool cards */}
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 180 120"
                    className="pointer-events-none absolute inset-0 w-full h-full opacity-35 group-hover:opacity-65 transition-opacity"
                    fill="none"
                  >
                    <path
                      d="M95 16 L132 46 L162 24 M132 46 L148 92 L98 106"
                      stroke="rgba(56, 232, 255, 0.25)"
                      strokeWidth="0.8"
                    />
                    <circle cx="95" cy="16" r="1.4" fill="#38BDF8" />
                    <circle cx="132" cy="46" r="1.8" fill="#00E5FF" />
                    <circle cx="162" cy="24" r="1.3" fill="#5CF9FF" />
                    <circle cx="148" cy="92" r="1.5" fill="#38BDF8" />
                    <circle cx="98" cy="106" r="1.2" fill="#00E5FF" />
                  </svg>
                  <div className="relative z-10 w-10 h-10 rounded-xl bg-[#051B38] border border-cyan-400/40 flex items-center justify-center mb-3 group-hover:shadow-[0_0_14px_rgba(0,229,255,0.28)] transition-shadow">
                    <Icon className="w-5 h-5 text-[#00E5FF]" />
                  </div>
                  <div className="relative z-10 text-[14.5px] font-semibold text-white">
                    {tool.title}
                  </div>
                  <p className="relative z-10 mt-1 text-[12px] text-[#8FA8C8] leading-snug">
                    {tool.description}
                  </p>
                </motion.button>
              );
            })}
          </div>
        </section>

        {/* Recent Investigations Table Card */}
        <section className="tl-card rounded-2xl p-4 sm:px-5">
          <div className="flex items-center justify-between mb-2.5">
            <h2 className="text-[17px] font-bold text-white">Recent Investigations</h2>
            <button
              type="button"
              onClick={() => onNavigateTab('history')}
              className="text-[13px] font-medium text-[#9EB4CF] hover:text-[#00E5FF] flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <span>View all</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {filteredInvestigations.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <p className="text-sm text-[#8FA8C8]">
                {searchQuery.trim()
                  ? `No investigations match “${searchQuery}”.`
                  : 'No investigations yet. Start a verification to generate your first forensic report.'}
              </p>
              <button
                type="button"
                onClick={() => onStartInvestigation('url')}
                className="text-xs text-[#00E5FF] hover:underline font-medium"
              >
                Start a new investigation
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[600px]">
                <thead>
                  <tr className="border-b border-cyan-500/20 text-[11px] font-semibold uppercase tracking-wider text-[#7C96B6]">
                    <th className="py-2.5 pr-3">Media</th>
                    <th className="py-2.5 px-3">Title</th>
                    <th className="py-2.5 px-3">Type</th>
                    <th className="py-2.5 px-3">Result</th>
                    <th className="py-2.5 px-3">Date</th>
                    <th className="py-2.5 pl-2 w-10 text-right">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cyan-500/15">
                  {filteredInvestigations.map((item) => (
                    <tr
                      key={item.id}
                      onClick={() => onOpenReport(item)}
                      className="hover:bg-cyan-500/[0.06] transition-colors cursor-pointer group"
                    >
                      <td className="py-2 pr-3">
                        <div className="w-16 h-9 rounded-lg overflow-hidden border border-cyan-500/25 bg-[#04142B] shrink-0">
                          {item.thumbnailUrl ? (
                            <img
                              src={item.thumbnailUrl}
                              alt={item.title}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-[#00E5FF]">
                              <FileText className="w-4 h-4" />
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="py-2 px-3">
                        <div className="text-[13.5px] font-semibold text-white group-hover:text-[#00E5FF] transition-colors">
                          {item.title}
                        </div>
                        <div className="text-[11.5px] text-[#7E9AB8] truncate max-w-[230px]">
                          {item.subtitle}
                        </div>
                      </td>
                      <td className="py-2 px-3">
                        <div className="flex items-center gap-1.5 text-[12.5px] text-[#B8CCE4] whitespace-nowrap">
                          {item.mediaType === 'Image' ? (
                            <ImageIcon className="w-3.5 h-3.5 text-[#7C96B6]" />
                          ) : item.mediaType === 'Text' ? (
                            <FileText className="w-3.5 h-3.5 text-[#7C96B6]" />
                          ) : (
                            <Bookmark className="w-3.5 h-3.5 text-[#7C96B6]" />
                          )}
                          <span>{item.mediaType}</span>
                        </div>
                      </td>
                      <td className="py-2 px-3">
                        <span
                          className={`inline-flex items-center justify-center px-3 py-0.5 rounded-full text-[11.5px] font-semibold border whitespace-nowrap ${getVerdictBadgeClasses(
                            item.result
                          )}`}
                        >
                          {item.result}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-[12px] text-[#B8CCE4] tabular-nums whitespace-nowrap">
                        <div>{item.dateLabel}</div>
                        <div className="text-[11px] text-[#7E9AB8]">{item.timeLabel}</div>
                      </td>
                      <td
                        className="py-2 pl-2 text-right relative"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setOpenRowMenuId((prev) => (prev === item.id ? null : item.id))
                          }
                          aria-label={`Actions for ${item.title}`}
                          className="p-1.5 rounded-lg text-[#8FA8C8] hover:text-white hover:bg-cyan-500/15 cursor-pointer"
                        >
                          <MoreVertical className="w-4 h-4" />
                        </button>

                        {openRowMenuId === item.id && (
                          <div className="absolute right-2 top-11 w-44 tl-card rounded-xl p-1.5 z-30 text-left shadow-xl">
                            <button
                              type="button"
                              onClick={() => {
                                setOpenRowMenuId(null);
                                onOpenReport(item);
                              }}
                              className="w-full px-3 py-1.5 rounded-lg text-xs text-white hover:bg-cyan-500/15 flex items-center gap-2 cursor-pointer"
                            >
                              <FileText className="w-3.5 h-3.5 text-[#00E5FF]" />
                              <span>View Report</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setOpenRowMenuId(null);
                                onToggleSave(item.id);
                              }}
                              className="w-full px-3 py-1.5 rounded-lg text-xs text-white hover:bg-cyan-500/15 flex items-center gap-2 cursor-pointer"
                            >
                              <Bookmark className="w-3.5 h-3.5 text-[#00E5FF]" />
                              <span>{item.saved ? 'Remove Saved' : 'Save Report'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setOpenRowMenuId(null);
                                onDeleteInvestigation(item.id);
                              }}
                              className="w-full px-3 py-1.5 rounded-lg text-xs text-rose-300 hover:bg-rose-500/15 flex items-center gap-2 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Delete</span>
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* Right Column (~32%) */}
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, delay: 0.1 }}
        className="xl:col-span-4 space-y-4"
      >
        {/* Investigation Stats Card */}
        <section className="tl-card rounded-2xl p-4 sm:p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[16px] font-bold text-white">Investigation Stats</h2>
            <div className="relative">
              <button
                type="button"
                onClick={() => setTimeframeMenuOpen((prev) => !prev)}
                className="px-3 py-1 rounded-lg bg-[#051B38] border border-cyan-500/35 text-[12px] text-[#CBE0F5] hover:border-cyan-300 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <span>{timeframe}</span>
                <span className="text-[10px]">⌄</span>
              </button>

              {timeframeMenuOpen && (
                <div className="absolute right-0 mt-1.5 w-36 tl-card rounded-xl p-1 z-30 shadow-xl">
                  {(['Last 7 days', 'Last 30 days', 'All time'] as StatsTimeframe[]).map(
                    (tf) => (
                      <button
                        key={tf}
                        type="button"
                        onClick={() => {
                          setTimeframe(tf);
                          setTimeframeMenuOpen(false);
                        }}
                        className={`w-full text-left px-3 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                          timeframe === tf
                            ? 'bg-cyan-500/20 text-[#00E5FF] font-semibold'
                            : 'text-[#CBE0F5] hover:bg-cyan-500/10'
                        }`}
                      >
                        {tf}
                      </button>
                    )
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="tl-card-subtle rounded-xl p-3 flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-full bg-[#051E3E] border border-cyan-400/40 flex items-center justify-center shrink-0">
                <FileText className="w-4 h-4 text-[#00E5FF]" />
              </div>
              <div>
                <div className="text-[20px] font-bold text-white tabular-nums leading-none">
                  {stats.totalInvestigations}
                </div>
                <div className="text-[11px] text-[#8FA8C8] mt-1">Investigations</div>
                <div className="text-[11px] font-semibold text-emerald-400 mt-0.5 tabular-nums">
                  ↑ {stats.investigationsDelta}
                </div>
              </div>
            </div>

            <div className="tl-card-subtle rounded-xl p-3 flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-full bg-[#051E3E] border border-cyan-400/40 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-4 h-4 text-[#00E5FF]" />
              </div>
              <div>
                <div className="text-[20px] font-bold text-white tabular-nums leading-none">
                  {stats.accuracyRate}
                </div>
                <div className="text-[11px] text-[#8FA8C8] mt-1">Accuracy Rate</div>
                <div className="text-[11px] font-semibold text-emerald-400 mt-0.5 tabular-nums">
                  ↑ {stats.accuracyDelta}
                </div>
              </div>
            </div>

            <div className="tl-card-subtle rounded-xl p-3 flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-full bg-[#051E3E] border border-cyan-400/40 flex items-center justify-center shrink-0">
                <Users className="w-4 h-4 text-[#00E5FF]" />
              </div>
              <div>
                <div className="text-[20px] font-bold text-white tabular-nums leading-none">
                  {stats.deepfakesDetected}
                </div>
                <div className="text-[11px] text-[#8FA8C8] mt-1">Deepfakes Detected</div>
                <div className="text-[11px] font-semibold text-emerald-400 mt-0.5 tabular-nums">
                  ↑ {stats.deepfakesDelta}
                </div>
              </div>
            </div>

            <div className="tl-card-subtle rounded-xl p-3 flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-full bg-[#051E3E] border border-cyan-400/40 flex items-center justify-center shrink-0">
                <Clock className="w-4 h-4 text-[#00E5FF]" />
              </div>
              <div>
                <div className="text-[20px] font-bold text-white tabular-nums leading-none">
                  {stats.avgAnalysisTime}
                </div>
                <div className="text-[11px] text-[#8FA8C8] mt-1">Avg. Analysis Time</div>
                <div className="text-[11px] font-semibold text-emerald-400 mt-0.5 tabular-nums">
                  ↓ {stats.avgTimeDelta}
                </div>
              </div>
            </div>
          </div>

          {/* Sparkline Strip matching Figma */}
          <button
            type="button"
            onClick={() => onNavigateTab('history')}
            className="w-full tl-card-subtle rounded-xl p-3 flex items-center justify-between gap-3 hover:border-cyan-300/60 transition-colors cursor-pointer text-left"
          >
            <svg viewBox="0 0 150 38" className="w-36 h-9 shrink-0" fill="none" aria-hidden="true">
              <defs>
                <linearGradient id="sparkFill" x1="0" y1="0" x2="0" y2="38" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#00E5FF" stopOpacity="0.35" />
                  <stop offset="100%" stopColor="#00E5FF" stopOpacity="0" />
                </linearGradient>
              </defs>
              <path
                d="M2 32 L26 28 L46 31 L74 20 L102 22 L128 8 L148 11 L148 37 L2 37 Z"
                fill="url(#sparkFill)"
              />
              <motion.path
                initial={{ pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: 0.9, ease: 'easeOut' }}
                d="M2 32 L26 28 L46 31 L74 20 L102 22 L128 8 L148 11"
                stroke="#00E5FF"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="74" cy="20" r="2.5" fill="#00E5FF" />
              <circle cx="128" cy="8" r="2.5" fill="#00E5FF" />
            </svg>
            <div className="flex-1 text-right">
              <div className="text-[11.5px] font-medium text-[#CBE0F5] leading-tight">
                More truth
                <br />a brighter tomorrow.
              </div>
              <ArrowRight className="w-3.5 h-3.5 text-[#00E5FF] inline-block mt-0.5" />
            </div>
          </button>
        </section>

        {/* Recent Activity Card */}
        <section className="tl-card rounded-2xl p-5">
          <div className="flex items-center justify-between mb-3.5">
            <h2 className="text-[16px] font-bold text-white">Recent Activity</h2>
            <button
              type="button"
              onClick={() => onNavigateTab('history')}
              className="text-[12.5px] font-medium text-[#9EB4CF] hover:text-[#00E5FF] flex items-center gap-1 transition-colors cursor-pointer"
            >
              <span>View all</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-3.5">
            {activities.slice(0, 5).map((act) => (
              <div
                key={act.id}
                onClick={() => {
                  if (act.investigationId) {
                    const found = investigations.find((i) => i.id === act.investigationId);
                    if (found) onOpenReport(found);
                  }
                }}
                className={`flex items-start justify-between gap-3 ${
                  act.investigationId ? 'cursor-pointer hover:opacity-90' : ''
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  {renderActivityIcon(act.kind)}
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-white truncate">
                      {act.title}
                    </div>
                    <div className="text-[11.5px] text-[#38BDF8] truncate">
                      {act.subtitle}
                    </div>
                  </div>
                </div>
                <span className="text-[11px] text-[#7E9AB8] whitespace-nowrap pt-0.5">
                  {act.timeAgo}
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* Bottom Quote Card with Holographic Brain Graphic */}
        <section className="tl-card rounded-2xl p-5 flex items-center justify-between gap-4 overflow-hidden relative">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-4 top-1/2 -translate-y-1/2 w-36 h-36 rounded-full opacity-45"
            style={{
              background:
                'radial-gradient(circle, rgba(0, 229, 255, 0.35) 0%, rgba(4, 18, 42, 0) 72%)',
            }}
          />
          <div className="space-y-2.5 relative z-10">
            <div className="text-2xl font-bold text-[#00E5FF] leading-none" aria-hidden="true">
              &ldquo;
            </div>
            <p className="text-[14.5px] font-medium text-white leading-snug">
              Truth isn&apos;t just what we see.
              <br />
              It&apos;s what we verify.
            </p>
            <div className="text-[12px] text-[#00E5FF] font-medium pt-0.5">
              — Yaali Detector
            </div>
          </div>

          {/* Glowing cyan wireframe brain illustration with pulsing neural nodes */}
          <svg
            viewBox="0 0 110 86"
            className="animate-tl-float w-24 h-20 shrink-0 opacity-95 relative z-10"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M36 62C22 62 14 51 16 38C17 29 24 22 33 20C36 12 45 8 55 10C63 8 72 12 76 19C86 20 94 28 94 39C94 50 86 58 75 59C72 64 65 67 57 65C52 70 43 68 36 62Z"
              stroke="#00E5FF"
              strokeOpacity="0.72"
              strokeWidth="1.2"
              fill="rgba(0,229,255,0.08)"
            />
            <path
              d="M33 20 L48 32 L32 45 L50 55 L64 40 L76 19 M48 32 L64 40 L78 48 M55 10 L54 34 L50 55"
              stroke="#38BDF8"
              strokeOpacity="0.75"
              strokeWidth="0.95"
            />
            {[
              [33, 20],
              [48, 32],
              [32, 45],
              [50, 55],
              [64, 40],
              [76, 19],
              [78, 48],
              [55, 10],
              [22, 36],
              [86, 35],
            ].map(([cx, cy], idx) => (
              <circle
                key={idx}
                cx={cx}
                cy={cy}
                r="2"
                fill="#5CF9FF"
                className="animate-tl-pulse-node"
                style={{ animationDelay: `${idx * 0.22}s` }}
              />
            ))}
          </svg>
        </section>
      </motion.div>
    </div>
  );
};
