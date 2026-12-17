import React, { useState } from 'react';
import {
  Bookmark,
  FileText,
  Image as ImageIcon,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import type { Investigation, VerdictType } from '../types';
import { filterInvestigations } from '../utils/truthlens';
import { getVerdictBadgeClasses } from './ReportModal';

interface HistoryReportsViewProps {
  mode: 'history' | 'reports';
  investigations: Investigation[];
  searchQuery: string;
  activeSearch?: {
    query: string;
    results: Investigation[];
    source: 'database' | 'ai-orchestrator';
  } | null;
  onClearSearch?: () => void;
  onStartNew: () => void;
  onOpenReport: (investigation: Investigation) => void;
  onToggleSave: (id: string) => void;
  onDelete: (id: string) => void;
}

export const HistoryReportsView: React.FC<HistoryReportsViewProps> = ({
  mode,
  investigations,
  searchQuery,
  activeSearch = null,
  onClearSearch,
  onStartNew,
  onOpenReport,
  onToggleSave,
  onDelete,
}) => {
  const [verdictFilter, setVerdictFilter] = useState<VerdictType | 'All'>('All');
  const onlySaved = mode === 'reports';
  const trimmedSearch = searchQuery.trim();
  const usingServerResults =
    !onlySaved &&
    Boolean(activeSearch && trimmedSearch && activeSearch.query === trimmedSearch);

  const filtered = usingServerResults && activeSearch
    ? filterInvestigations(activeSearch.results, '', verdictFilter, false)
    : filterInvestigations(
        investigations,
        searchQuery,
        verdictFilter,
        onlySaved
      );

  const verdictOptions: Array<VerdictType | 'All'> = [
    'All',
    'REAL',
    'UNREAL',
    'UNCERTAIN',
    'Likely Real',
    'Likely False',
    'Manipulated',
    'Uncertain',
  ];

  return (
    <div className="space-y-5">
      <div className="tl-card rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="text-[11px] font-semibold tracking-[0.16em] text-[#7CE7FF] uppercase">
            {onlySaved ? 'SAVED ARCHIVE' : 'VERIFICATION ARCHIVE'}
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold text-white mt-1">
            {onlySaved ? 'Saved Reports' : 'Investigation History'}
          </h1>
          <p className="text-sm text-[#9EB4CF] mt-1">
            {onlySaved
              ? 'Bookmarked forensic reports and verified evidence packets.'
              : 'Review past media analyses, deepfake checks, and source audits.'}
          </p>
        </div>

        <button
          type="button"
          onClick={onStartNew}
          className="tl-btn-cyan h-11 px-5 rounded-xl font-semibold text-sm flex items-center gap-2 shrink-0 cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>New Investigation</span>
        </button>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-2">
        {verdictOptions.map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => setVerdictFilter(option)}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
              verdictFilter === option
                ? 'bg-cyan-500/20 border-cyan-400 text-[#00E5FF]'
                : 'bg-[#04142B] border-cyan-500/25 text-[#9EB4CF] hover:text-white'
            }`}
          >
            {option}
          </button>
        ))}
      </div>

      {/* Results List */}
      <div className="tl-card rounded-2xl p-5">
        {trimmedSearch && (
          <div className="pb-3.5 mb-3.5 border-b border-cyan-500/15 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="text-[#B8CCE4]">
              Showing <span className="font-semibold text-white">{filtered.length}</span>{' '}
              {filtered.length === 1 ? 'result' : 'results'} for{' '}
              <span className="font-semibold text-[#00E5FF]">&ldquo;{trimmedSearch}&rdquo;</span>
              {usingServerResults && activeSearch && (
                <span className="ml-2 text-[#8FA8C8]">
                  ({activeSearch.source === 'ai-orchestrator' ? 'AI verified' : 'from archive'})
                </span>
              )}
            </div>
            {onClearSearch && (
              <button
                type="button"
                onClick={onClearSearch}
                className="text-[#00E5FF] hover:underline font-medium cursor-pointer"
              >
                Clear search
              </button>
            )}
          </div>
        )}
        {filtered.length === 0 ? (
          <div className="py-12 text-center space-y-3">
            <Search className="w-8 h-8 text-[#00E5FF] mx-auto opacity-80" />
            <div className="text-base font-semibold text-white">
              {onlySaved ? 'No saved reports found' : 'No matching investigations'}
            </div>
            <p className="text-sm text-[#8FA8C8] max-w-md mx-auto">
              {onlySaved
                ? 'Bookmark any investigation report to keep its forensic evidence and sources here.'
                : 'Try adjusting your search filter or launch a new AI media investigation.'}
            </p>
            <button
              type="button"
              onClick={onStartNew}
              className="tl-btn-cyan px-5 py-2.5 rounded-xl text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <span>Start Investigation</span>
            </button>
          </div>
        ) : (
          <div className="divide-y divide-cyan-500/15">
            {filtered.map((item) => (
              <div
                key={item.id}
                onClick={() => onOpenReport(item)}
                className="py-4 first:pt-1 last:pb-1 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-cyan-500/[0.05] px-2 rounded-xl transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-4 min-w-0">
                  <div className="w-20 h-12 rounded-lg overflow-hidden border border-cyan-500/25 bg-[#04142B] shrink-0">
                    {item.thumbnailUrl ? (
                      <img
                        src={item.thumbnailUrl}
                        alt={item.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-[#00E5FF]">
                        {item.mediaType === 'Image' ? (
                          <ImageIcon className="w-5 h-5" />
                        ) : (
                          <FileText className="w-5 h-5" />
                        )}
                      </div>
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-white truncate">
                      {item.title}
                    </div>
                    <div className="text-xs text-[#8FA8C8] truncate">{item.subtitle}</div>
                    <div className="text-[11px] text-[#6B87A8] mt-0.5 tabular-nums">
                      {item.mediaType} · {item.dateLabel} · {item.confidence}% confidence
                    </div>
                  </div>
                </div>

                <div
                  className="flex items-center gap-3 shrink-0"
                  onClick={(e) => e.stopPropagation()}
                >
                  <span
                    className={`px-3 py-1 rounded-full text-xs font-semibold border whitespace-nowrap ${getVerdictBadgeClasses(
                      item.result
                    )}`}
                  >
                    {item.result}
                  </span>
                  <button
                    type="button"
                    onClick={() => onToggleSave(item.id)}
                    aria-label={item.saved ? `Unsave ${item.title}` : `Save ${item.title}`}
                    className={`p-2 rounded-lg border transition-colors cursor-pointer ${
                      item.saved
                        ? 'bg-cyan-500/20 border-cyan-400 text-[#00E5FF]'
                        : 'bg-[#04142B] border-cyan-500/25 text-[#8FA8C8] hover:text-white'
                    }`}
                  >
                    <Bookmark className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(item.id)}
                    aria-label={`Delete ${item.title}`}
                    className="p-2 rounded-lg bg-[#04142B] border border-cyan-500/25 text-[#8FA8C8] hover:text-rose-300 hover:border-rose-500/40 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
