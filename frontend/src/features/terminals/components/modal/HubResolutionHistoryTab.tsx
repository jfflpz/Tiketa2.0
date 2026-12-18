import React, { useCallback } from 'react';
import { Clock, RefreshCw, ChevronLeft, ChevronRight, AlertCircle, FileText, ExternalLink } from 'lucide-react';
import { ticketsApi } from '../../../../api/client';
import { useAppStore } from '../../../../store/useAppStore';
import { StatusBadge } from '../../../../components/common/StatusBadge';
import { useHubTicketQuery } from './useHubTicketQuery';

export interface HubResolutionHistoryTabProps {
  hubId: string;
  hubName: string;
  onOpenTicketDrawer: (ticketId: string) => void;
}

export const HubResolutionHistoryTab: React.FC<HubResolutionHistoryTabProps> = ({
  hubId,
  hubName,
  onOpenTicketDrawer,
}) => {
  const currentUser = useAppStore((state) => state.currentUser);
  const fetcher = useCallback(
    (params: Parameters<typeof ticketsApi.getQueue>[0]) =>
      currentUser?.role === 'supervisor'
        ? ticketsApi.getHistory(params)
        : ticketsApi.getQueue(params),
    [currentUser?.role]
  );

  const {
    tickets,
    isLoading,
    isRefreshing,
    isStale,
    error,
    page,
    setPage,
    statusFilter,
    handleStatusFilterChange,
    hasMore,
    loadTickets: loadHistory,
  } = useHubTicketQuery<'CLSD' | 'RESL' | 'ALL'>({
    hubId,
    initialFilter: 'CLSD',
    fetcher,
    errorFallback: 'Failed to load resolution history',
  });

  return (
    <div className="space-y-4">
      {/* Tab Controls & Filter */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-bold text-ink">
              Ticket Resolution History for {hubName}
            </h3>
            {isStale && (
              <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 text-[10px] font-bold">
                Cached Data
              </span>
            )}
          </div>
          <p className="text-xs text-ink-subtle mt-0.5">
            Historical records loaded directly from the database for this terminal.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Status Filter */}
          <select
            aria-label="Filter resolution history by status"
            value={statusFilter}
            onChange={(e) => {
              handleStatusFilterChange(e.target.value as 'CLSD' | 'RESL' | 'ALL');
            }}
            className="text-xs py-1.5 px-2.5 bg-canvas border border-line rounded-xl text-ink focus:outline-none focus:border-orange-500 shadow-2xs"
          >
            <option value="CLSD">Closed Tickets Only</option>
            <option value="RESL">Resolved (Awaiting Conf)</option>
            <option value="ALL">All Past Tickets</option>
          </select>

          {/* Refresh Button */}
          <button
            type="button"
            onClick={() => loadHistory(true)}
            disabled={isRefreshing || isLoading}
            className="p-1.5 rounded-xl bg-canvas border border-line text-ink-subtle hover:text-orange-600 transition-colors"
            title="Refresh history records"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-orange-500' : ''}`} />
          </button>
        </div>
      </div>

      {/* Stale Warning Banner (when refresh failed but old data retained) */}
      {isStale && error && (
        <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-center justify-between gap-3 text-xs text-amber-900">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>Showing cached history records ({error}).</span>
          </div>
          <button
            type="button"
            onClick={() => loadHistory(true)}
            className="text-[11px] font-bold text-amber-800 underline hover:text-amber-950"
          >
            Retry Refresh
          </button>
        </div>
      )}

      {/* Primary Loading State */}
      {isLoading ? (
        <div className="p-12 bg-surface border border-line rounded-2xl text-center space-y-2">
          <RefreshCw className="w-6 h-6 animate-spin mx-auto text-orange-500" />
          <p className="text-xs font-semibold text-ink-subtle">Loading resolution history...</p>
        </div>
      ) : error && tickets.length === 0 ? (
        <div className="p-6 bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 rounded-2xl text-center space-y-2">
          <AlertCircle className="w-6 h-6 text-rose-600 mx-auto" />
          <p className="text-xs font-semibold text-rose-900 dark:text-rose-300">{error}</p>
          <button
            type="button"
            onClick={() => loadHistory(false)}
            className="text-xs px-3 py-1 bg-surface border border-rose-300 rounded-lg text-rose-800 dark:text-rose-300 font-bold hover:bg-rose-100"
          >
            Retry Query
          </button>
        </div>
      ) : tickets.length === 0 ? (
        <div className="p-12 bg-canvas border border-line rounded-2xl text-center space-y-2">
          <FileText className="w-8 h-8 text-ink-faint mx-auto" />
          <h4 className="text-xs font-bold text-ink">No Historical Records Found</h4>
          <p className="text-xs text-ink-subtle max-w-sm mx-auto">
            There are no {statusFilter === 'CLSD' ? 'closed' : statusFilter === 'RESL' ? 'resolved' : ''} tickets on record for {hubName}.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {tickets.map((t) => (
            <div
              key={t.id}
              role="button"
              tabIndex={0}
              onClick={() => onOpenTicketDrawer(t.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onOpenTicketDrawer(t.id);
                }
              }}
              aria-label={`Inspect ticket ${t.ticketCode}: ${t.task}`}
              className="bg-surface border border-line rounded-2xl p-4 shadow-2xs hover:border-orange-400 transition-all cursor-pointer space-y-2 focus:outline-none focus:ring-2 focus:ring-orange-400"
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-lg bg-ink text-surface">
                    {t.ticketCode}
                  </span>
                  <h4 className="text-xs font-bold text-ink">{t.task}</h4>
                  <StatusBadge status={t.status} size="sm" />
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-mono text-ink-subtle tabular-nums">
                    {t.dateFinished ? `Closed ${t.dateFinished}` : `Started ${t.dateStarted}`}
                  </span>
                  <span className="py-1 px-2 rounded-lg bg-canvas border border-line text-ink-subtle text-[10px] font-semibold inline-flex items-center gap-1 hover:bg-orange-50 hover:text-orange-600 transition-colors">
                    <ExternalLink className="w-3 h-3" />
                    <span>Inspect</span>
                  </span>
                </div>
              </div>

              <p className="text-xs text-ink-muted line-clamp-2">
                {t.description || 'No description provided.'}
              </p>

              <div className="pt-2 border-t border-line flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-subtle">
                <div className="flex items-center gap-2">
                  <span>
                    Requestor: <strong className="text-ink">{t.requestor}</strong> ({t.department})
                  </span>
                  <span>•</span>
                  <span>
                    Worked By: <strong className="text-emerald-700 dark:text-emerald-400">{t.workedBy || 'Unassigned'}</strong>
                  </span>
                </div>
                {t.duration && (
                  <span className="font-mono font-bold text-ink flex items-center gap-1 tabular-nums">
                    <Clock className="w-3 h-3 text-ink-faint" />
                    Labor: {t.duration}h
                  </span>
                )}
              </div>
            </div>
          ))}

          {/* Pagination Controls */}
          {(page > 1 || hasMore) && (
            <div className="flex items-center justify-between pt-2 border-t border-line">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1 || isLoading}
                className="py-1.5 px-3 rounded-xl border border-line bg-canvas text-xs font-bold text-ink disabled:opacity-40 disabled:cursor-not-allowed hover:bg-surface inline-flex items-center gap-1"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Previous Page</span>
              </button>

              <span className="text-xs text-ink-subtle font-mono tabular-nums">
                Page {page}
              </span>

              <button
                type="button"
                onClick={() => setPage((p) => p + 1)}
                disabled={!hasMore || isLoading}
                className="py-1.5 px-3 rounded-xl border border-line bg-canvas text-xs font-bold text-ink disabled:opacity-40 disabled:cursor-not-allowed hover:bg-surface inline-flex items-center gap-1"
              >
                <span>Next Page</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
