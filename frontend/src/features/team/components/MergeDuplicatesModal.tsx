import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeftRight,
  ArrowRight,
  CheckCircle2,
  GitMerge,
  History,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import {
  directoryApi,
  extractApiErrorMessage,
  type DuplicatePairOut,
  type RequesterMergeLogItem,
} from '../../../api/client';
import { useAppStore } from '../../../store/useAppStore';

export interface MergeDuplicatesModalProps {
  isOpen: boolean;
  onClose: () => void;
  onChanged?: () => void;
  unlinkedCount?: number;
}

function formatManilaDateTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Manila',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(dt);
}

export const MergeDuplicatesModal: React.FC<MergeDuplicatesModalProps> = ({
  isOpen,
  onClose,
  onChanged,
  unlinkedCount,
}) => {
  const mergeRequestersApi = useAppStore((state) => state.mergeRequestersApi);
  const autoCreateUnlinkedApi = useAppStore((state) => state.autoCreateUnlinkedApi);

  const [activeTab, setActiveTab] = useState<'pending' | 'logs'>('pending');
  const [pairs, setPairs] = useState<DuplicatePairOut[]>([]);
  const [mergeLogs, setMergeLogs] = useState<RequesterMergeLogItem[]>([]);
  const [logSearch, setLogSearch] = useState('');
  const [dismissedKeys, setDismissedKeys] = useState<Record<string, boolean>>({});
  const [isLoading, setIsLoading] = useState(false);
  const [isAutoCreating, setIsAutoCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mergingKey, setMergingKey] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!isOpen) return;
    setIsLoading(true);
    setError(null);
    try {
      const [rows, logRows] = await Promise.all([
        directoryApi.listDuplicateCandidates(100),
        directoryApi.listMergeLogs({ limit: 100 }),
      ]);
      setPairs(Array.isArray(rows) ? rows : []);
      setMergeLogs(Array.isArray(logRows) ? logRows : []);
    } catch (err: unknown) {
      setError(extractApiErrorMessage(err, 'Failed to load duplicate suggestions and merge logs.'));
    } finally {
      setIsLoading(false);
    }
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      void loadData();
    }
  }, [isOpen, loadData]);

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    if (!q) return mergeLogs;
    return mergeLogs.filter(
      (log) =>
        log.source_full_name.toLowerCase().includes(q) ||
        log.target_full_name.toLowerCase().includes(q) ||
        (log.source_identifier || '').toLowerCase().includes(q) ||
        (log.target_identifier || '').toLowerCase().includes(q) ||
        log.merged_by_name.toLowerCase().includes(q)
    );
  }, [mergeLogs, logSearch]);

  if (!isOpen || typeof document === 'undefined') return null;

  const pairKey = (p: DuplicatePairOut) =>
    [p.source.requester_id, p.target.requester_id].sort().join('::');

  const visiblePairs = pairs.filter((p) => !dismissedKeys[pairKey(p)]);

  const handleSwap = (idx: number) => {
    setPairs((prev) =>
      prev.map((p, i) => {
        if (i !== idx || !p.can_swap) return p;
        return { ...p, source: p.target, target: p.source };
      })
    );
  };

  const handleMerge = async (pair: DuplicatePairOut) => {
    const key = pairKey(pair);
    setMergingKey(key);
    try {
      const res = await mergeRequestersApi({
        source_requester_id: pair.source.requester_id,
        target_requester_id: pair.target.requester_id,
      });
      if (res) {
        onChanged?.();
        await loadData();
      }
    } finally {
      setMergingKey(null);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="merge-duplicates-modal-title"
    >
      <div className="fixed inset-0" onClick={mergingKey ? undefined : onClose} aria-hidden="true" />
      <div className="relative z-10 w-full max-w-3xl bg-surface border border-line rounded-3xl shadow-2xl flex flex-col max-h-[85vh] overflow-hidden">
        <div className="p-5 border-b border-line space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-orange-500/15 text-orange-600 dark:text-orange-400">
                <GitMerge className="w-5 h-5" />
              </div>
              <div>
                <h3 id="merge-duplicates-modal-title" className="text-base font-bold text-ink">
                  Review &amp; Merge Possible Duplicates ({visiblePairs.length})
                </h3>
                <p className="text-xs text-ink-subtle">
                  Consolidate duplicate profiles and audit previously merged requester records.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={isAutoCreating || isLoading || Boolean(mergingKey)}
                onClick={async () => {
                  setIsAutoCreating(true);
                  try {
                    const res = await autoCreateUnlinkedApi();
                    if (res) {
                      onChanged?.();
                      await loadData();
                    }
                  } finally {
                    setIsAutoCreating(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 dark:bg-canvas dark:border dark:border-line dark:hover:bg-zinc-800 text-white dark:text-ink text-xs font-bold shadow-xs transition-colors press-fx disabled:opacity-50 whitespace-nowrap"
                title="Scan unlinked historical job logs and auto-create provisional NE-ID profiles for exact unique names"
              >
                {isAutoCreating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                )}
                <span>
                  {isAutoCreating
                    ? 'Scanning...'
                    : `Auto-Create Unlinked${unlinkedCount ? ` (${unlinkedCount})` : ''}`}
                </span>
              </button>
              <button
                type="button"
                disabled={isLoading || isAutoCreating || Boolean(mergingKey)}
                onClick={() => void loadData()}
                className="p-2 rounded-xl bg-canvas border border-line text-ink-subtle hover:text-ink transition-colors disabled:opacity-50"
                title="Refresh duplicates and merge logs"
              >
                <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                disabled={Boolean(mergingKey) || isAutoCreating}
                onClick={onClose}
                className="p-2 rounded-xl text-ink-subtle hover:text-ink hover:bg-canvas transition-colors disabled:opacity-50"
                aria-label="Close duplicate review modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="inline-flex items-center gap-1 p-1 rounded-2xl bg-canvas border border-line text-xs">
            <button
              type="button"
              onClick={() => setActiveTab('pending')}
              className={`px-3 py-1.5 rounded-xl font-bold inline-flex items-center gap-1.5 transition-colors ${
                activeTab === 'pending'
                  ? 'bg-orange-500 text-white shadow-2xs'
                  : 'text-ink-subtle hover:text-ink'
              }`}
            >
              <GitMerge className="w-3.5 h-3.5" />
              <span>Pending Review ({visiblePairs.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('logs')}
              className={`px-3 py-1.5 rounded-xl font-bold inline-flex items-center gap-1.5 transition-colors ${
                activeTab === 'logs'
                  ? 'bg-orange-500 text-white shadow-2xs'
                  : 'text-ink-subtle hover:text-ink'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span>Merge History ({mergeLogs.length})</span>
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {error && (
            <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200">
              {error}
            </div>
          )}

          {isLoading ? (
            <div className="py-12 text-center space-y-2 text-xs text-ink-subtle">
              <Loader2 className="w-6 h-6 text-orange-500 animate-spin mx-auto" />
              <p>Loading duplicate candidates and merge history...</p>
            </div>
          ) : activeTab === 'logs' ? (
            <div className="space-y-3">
              {mergeLogs.length > 0 && (
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-ink-faint absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={logSearch}
                    onChange={(e) => setLogSearch(e.target.value)}
                    placeholder="Search merged name, ID/NE ref, or merged by..."
                    aria-label="Search merge history"
                    className="w-full pl-8 pr-3 py-2 rounded-xl bg-canvas border border-line text-xs text-ink placeholder:text-ink-faint focus:outline-none focus:border-orange-500"
                  />
                </div>
              )}

              {filteredLogs.length === 0 ? (
                <div className="py-12 text-center space-y-2 text-xs text-ink-subtle">
                  <History className="w-8 h-8 text-ink-faint mx-auto" />
                  <p className="font-semibold text-ink">
                    {mergeLogs.length === 0
                      ? 'No requester merges recorded yet.'
                      : 'No merge log entries match your search.'}
                  </p>
                </div>
              ) : (
                filteredLogs.map((log) => (
                  <div
                    key={log.id}
                    className="bg-canvas border border-line rounded-2xl p-4 space-y-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <span className="font-bold text-rose-700 dark:text-rose-300">
                          {log.source_full_name}
                        </span>
                        {log.source_identifier && (
                          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-surface border border-line text-ink-subtle">
                            {log.source_identifier}
                          </span>
                        )}
                        <ArrowRight className="w-3.5 h-3.5 text-orange-500 shrink-0" />
                        <span className="font-bold text-emerald-700 dark:text-emerald-300">
                          {log.target_full_name}
                        </span>
                        {log.target_identifier && (
                          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-surface border border-line text-ink-subtle">
                            {log.target_identifier}
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-ink-faint shrink-0">
                        {formatManilaDateTime(log.created_at)}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-subtle">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="px-2 py-0.5 rounded-full bg-surface border border-line">
                          {log.merged_tickets} ticket(s)
                        </span>
                        {log.merged_assets > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-surface border border-line">
                            {log.merged_assets} asset(s)
                          </span>
                        )}
                        {log.merged_delegations > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-surface border border-line">
                            {log.merged_delegations} delegation(s)
                          </span>
                        )}
                        {log.merged_past_jobs > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-surface border border-line">
                            {log.merged_past_jobs} past job(s)
                          </span>
                        )}
                        {log.email_recovered && (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-200 font-semibold">
                            Email recovered
                          </span>
                        )}
                      </div>
                      <span>
                        Merged by <strong className="text-ink">{log.merged_by_name}</strong>
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          ) : visiblePairs.length === 0 ? (
            <div className="py-12 text-center space-y-2 text-xs text-ink-subtle">
              <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
              <p className="font-semibold text-ink">No possible duplicates need review right now.</p>
              <p>Run &quot;Auto-Create from Unlinked&quot; or check back after adding new provisional profiles.</p>
            </div>
          ) : (
            visiblePairs.map((pair) => {
              const key = pairKey(pair);
              const originalIndex = pairs.findIndex((p) => pairKey(p) === key);
              const isMerging = mergingKey === key;
              return (
                <div
                  key={key}
                  className="bg-canvas border border-line rounded-2xl p-4 space-y-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-200">
                      {pair.reason} • {pair.score}% match
                    </span>
                    <button
                      type="button"
                      disabled={Boolean(mergingKey)}
                      onClick={() => setDismissedKeys((prev) => ({ ...prev, [key]: true }))}
                      className="text-[11px] text-ink-subtle hover:text-ink underline"
                    >
                      Not a duplicate (Skip)
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] items-center gap-3">
                    {/* Source (Will be merged & deactivated) */}
                    <div className="p-3 rounded-xl bg-surface border border-line space-y-1">
                      <div className="text-[10px] font-bold uppercase text-rose-600 dark:text-rose-400">
                        Merge From (Deactivated)
                      </div>
                      <div className="font-bold text-ink">{pair.source.full_name}</div>
                      <div className="font-mono text-[11px] text-ink-subtle">
                        {pair.source.identifier || 'NE'}
                        {pair.source.is_id_pending ? ' • Pending HR ID' : ''} • {pair.source.ticket_count} ticket(s)
                      </div>
                      <div className="text-[11px] text-ink-subtle">
                        {pair.source.location_name || '—'} / {pair.source.department_name || '—'}
                      </div>
                    </div>

                    <div className="flex items-center justify-center gap-1.5">
                      <ArrowRight className="w-4 h-4 text-orange-500 hidden md:block" />
                      {pair.can_swap && (
                        <button
                          type="button"
                          disabled={Boolean(mergingKey)}
                          onClick={() => handleSwap(originalIndex)}
                          title="Swap merge direction"
                          className="p-1.5 rounded-lg bg-surface border border-line text-ink-subtle hover:text-ink transition-colors disabled:opacity-50"
                        >
                          <ArrowLeftRight className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    {/* Target (Kept) */}
                    <div className="p-3 rounded-xl bg-surface border border-emerald-300/70 dark:border-emerald-800 space-y-1">
                      <div className="text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-400">
                        Keep Target Profile
                      </div>
                      <div className="font-bold text-ink">{pair.target.full_name}</div>
                      <div className="font-mono text-[11px] text-ink-subtle">
                        {pair.target.requester_type === 'employee'
                          ? `Emp ID #${pair.target.identifier || ''}`
                          : `${pair.target.identifier || 'NE'}${pair.target.is_id_pending ? ' • Pending HR ID' : ''}`}{' '}
                        • {pair.target.ticket_count} ticket(s)
                      </div>
                      <div className="text-[11px] text-ink-subtle">
                        {pair.target.location_name || '—'} / {pair.target.department_name || '—'}
                      </div>
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={Boolean(mergingKey)}
                      onClick={() => void handleMerge(pair)}
                      className="px-3.5 py-1.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white font-bold inline-flex items-center gap-1.5 transition-colors press-fx disabled:opacity-60"
                    >
                      {isMerging ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <GitMerge className="w-3.5 h-3.5" />
                      )}
                      <span>{isMerging ? 'Merging...' : '1-Click Merge'}</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
