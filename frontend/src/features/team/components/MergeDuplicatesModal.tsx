import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeftRight, ArrowRight, CheckCircle2, GitMerge, Loader2, RefreshCw, X } from 'lucide-react';
import { directoryApi, extractApiErrorMessage, type DuplicatePairOut } from '../../../api/client';
import { useAppStore } from '../../../store/useAppStore';

export interface MergeDuplicatesModalProps {
  isOpen: boolean;
  onClose: () => void;
  onChanged?: () => void;
}

export const MergeDuplicatesModal: React.FC<MergeDuplicatesModalProps> = ({
  isOpen,
  onClose,
  onChanged,
}) => {
  const mergeRequestersApi = useAppStore((state) => state.mergeRequestersApi);

  const [pairs, setPairs] = useState<DuplicatePairOut[]>([]);
  const [dismissedKeys, setDismissedKeys] = useState<Record<string, boolean>>({});
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mergingKey, setMergingKey] = useState<string | null>(null);

  const loadPairs = useCallback(async () => {
    if (!isOpen) return;
    setIsLoading(true);
    setError(null);
    try {
      const rows = await directoryApi.listDuplicateCandidates(100);
      setPairs(Array.isArray(rows) ? rows : []);
    } catch (err: unknown) {
      setError(extractApiErrorMessage(err, 'Failed to load possible duplicate profiles.'));
    } finally {
      setIsLoading(false);
    }
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      void loadPairs();
    }
  }, [isOpen, loadPairs]);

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
        await loadPairs();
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
        <div className="p-5 border-b border-line flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-orange-500/15 text-orange-600 dark:text-orange-400">
              <GitMerge className="w-5 h-5" />
            </div>
            <div>
              <h3 id="merge-duplicates-modal-title" className="text-base font-bold text-ink">
                Review &amp; Merge Possible Duplicates ({visiblePairs.length})
              </h3>
              <p className="text-xs text-ink-subtle">
                Transfers all tickets, delegations, past-job requests, and assets from the duplicate record into the primary profile.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={isLoading || Boolean(mergingKey)}
              onClick={() => void loadPairs()}
              className="p-2 rounded-xl bg-canvas border border-line text-ink-subtle hover:text-ink transition-colors disabled:opacity-50"
              title="Refresh suggestions"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              disabled={Boolean(mergingKey)}
              onClick={onClose}
              className="p-2 rounded-xl text-ink-subtle hover:text-ink hover:bg-canvas transition-colors disabled:opacity-50"
            >
              <X className="w-4 h-4" />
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
              <p>Scanning active profiles for partial names, initials, and typos...</p>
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
