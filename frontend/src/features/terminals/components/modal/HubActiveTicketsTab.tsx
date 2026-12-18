import React from 'react';
import {
  Plus,
  CheckCircle2,
  ArrowRight,
  ExternalLink,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  AlertCircle,
} from 'lucide-react';
import { ticketsApi } from '../../../../api/client';
import { formatStandardTime } from '../../../../utils/timeFormat';
import { StatusBadge } from '../../../../components/common/StatusBadge';
import { useHubTicketQuery } from './useHubTicketQuery';

export interface HubActiveTicketsTabProps {
  hubId: string;
  hubName: string;
  totalActiveCount: number;
  onOpenTicketDrawer: (ticketId: string) => void;
  onOpenWorkbenchForTicket: (ticketId: string) => void;
  onQuickIntake: () => void;
}

export const HubActiveTicketsTab: React.FC<HubActiveTicketsTabProps> = ({
  hubId,
  hubName,
  totalActiveCount,
  onOpenTicketDrawer,
  onOpenWorkbenchForTicket,
  onQuickIntake,
}) => {
  const {
    tickets,
    isLoading,
    isRefreshing,
    isStale,
    error,
    page,
    setPage,
    pageSize,
    statusFilter,
    handleStatusFilterChange,
    hasMore,
    loadTickets: loadActiveTickets,
  } = useHubTicketQuery<'ALL' | 'OPEN' | 'PROG' | 'RESL'>({
    hubId,
    initialFilter: 'ALL',
    fetcher: ticketsApi.getQueue,
    errorFallback: 'Failed to load active tickets',
  });

  const startIndex = (page - 1) * pageSize + 1;
  const endIndex = (page - 1) * pageSize + tickets.length;

  return (
    <div className="space-y-4">
      {/* Tab Controls & Filter Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-bold text-ink">
              Active Tickets at {hubName}
            </h3>
            <span className="font-mono text-xs px-2 py-0.5 rounded-full bg-orange-100 text-orange-800 font-bold">
              {totalActiveCount} Total Active
            </span>
            {isStale && (
              <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 text-[10px] font-bold">
                Cached Data
              </span>
            )}
          </div>
          <p className="text-xs text-ink-subtle mt-0.5">
            Real-time server-paginated active tickets for this terminal station.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Status Sub-Filter */}
          <select
            aria-label="Filter active tickets by status"
            value={statusFilter}
            onChange={(e) => {
              handleStatusFilterChange(e.target.value as 'ALL' | 'OPEN' | 'PROG' | 'RESL');
            }}
            className="text-xs py-1.5 px-2.5 bg-canvas border border-line rounded-xl text-ink focus:outline-none focus:border-orange-500 shadow-2xs"
          >
            <option value="ALL">All Active Statuses</option>
            <option value="OPEN">Open Only</option>
            <option value="PROG">In Progress</option>
            <option value="RESL">Awaiting Confirmation</option>
          </select>

          {/* Refresh Button */}
          <button
            type="button"
            onClick={() => loadActiveTickets(true)}
            disabled={isRefreshing || isLoading}
            className="p-1.5 rounded-xl bg-canvas border border-line text-ink-subtle hover:text-orange-600 transition-colors"
            title="Refresh active tickets"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-orange-500' : ''}`} />
          </button>

          {/* New Ticket Intake */}
          <button
            type="button"
            onClick={onQuickIntake}
            className="py-1.5 px-3 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm transition-colors press-fx"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Ticket Intake</span>
          </button>
        </div>
      </div>

      {/* Stale Warning Banner (when refresh failed but old data retained) */}
      {isStale && error && (
        <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-center justify-between gap-3 text-xs text-amber-900">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>Showing cached active tickets ({error}).</span>
          </div>
          <button
            type="button"
            onClick={() => loadActiveTickets(true)}
            className="text-[11px] font-bold text-amber-800 underline hover:text-amber-950"
          >
            Retry Refresh
          </button>
        </div>
      )}

      {/* Loading State */}
      {isLoading ? (
        <div className="p-12 bg-surface border border-line rounded-2xl text-center space-y-2">
          <RefreshCw className="w-6 h-6 animate-spin mx-auto text-orange-500" />
          <p className="text-xs font-semibold text-ink-subtle">Loading active tickets...</p>
        </div>
      ) : error && tickets.length === 0 ? (
        <div className="p-8 bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 rounded-2xl text-center space-y-2">
          <AlertCircle className="w-6 h-6 text-rose-600 mx-auto" />
          <p className="text-xs font-semibold text-rose-900 dark:text-rose-300">{error}</p>
          <button
            type="button"
            onClick={() => loadActiveTickets(false)}
            className="text-xs px-3 py-1 bg-surface border border-rose-300 rounded-lg text-rose-800 dark:text-rose-300 font-bold hover:bg-rose-100"
          >
            Retry Loading
          </button>
        </div>
      ) : tickets.length === 0 ? (
        <div className="bg-surface border border-line rounded-2xl p-8 text-center space-y-2">
          <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <h4 className="text-sm font-bold text-ink">No Active Tickets</h4>
          <p className="text-xs text-ink-subtle max-w-sm mx-auto">
            {statusFilter !== 'ALL'
              ? `No ${statusFilter} tickets found for ${hubName}.`
              : `All repair queues and service requests for ${hubName} are currently resolved or clear.`}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {/* Page vs Total Indicator */}
          <div className="flex items-center justify-between text-xs text-ink-subtle px-1 tabular-nums">
            <span>
              Showing <strong className="text-ink">{startIndex}–{endIndex}</strong> of{' '}
              <strong className="text-ink">{totalActiveCount}</strong> total active tickets
            </span>
            {statusFilter !== 'ALL' && (
              <span className="text-[11px] text-ink-subtle font-mono">
                Filtered: {statusFilter}
              </span>
            )}
          </div>

          {/* Ticket Items */}
          {tickets.map((t) => (
            <div
              key={t.id}
              className="bg-surface border border-line rounded-2xl p-4 shadow-2xs hover:border-orange-400 transition-all flex flex-col md:flex-row md:items-center justify-between gap-4"
            >
              <div className="space-y-1.5 flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-lg bg-ink text-surface">
                    {t.ticketCode}
                  </span>
                  <span className="text-xs font-bold text-ink truncate max-w-[220px]">
                    {t.task}
                  </span>
                  <StatusBadge status={t.status} size="sm" />
                  {t.mode && (
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-canvas border border-line text-ink-subtle uppercase">
                      {t.mode === 'SITE' ? 'Onsite' : 'Remote'}
                    </span>
                  )}
                </div>

                <p className="text-xs text-ink-muted line-clamp-2">
                  {t.description || 'No description provided.'}
                </p>

                <div className="flex items-center gap-3 text-[11px] text-ink-subtle flex-wrap">
                  <span>
                    Requestor: <strong className="text-ink">{t.requestor}</strong>
                  </span>
                  <span>•</span>
                  <span>
                    Dept: <strong className="text-ink">{t.department}</strong>
                  </span>
                  <span>•</span>
                  <span>Started: {t.dateStarted} {t.timeStarted ? formatStandardTime(t.timeStarted) : ''}</span>
                  {t.workedBy && (
                    <>
                      <span>•</span>
                      <span>
                        Assigned: <strong className="text-emerald-700 dark:text-emerald-400">{t.workedBy}</strong>
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 border-t border-line md:border-t-0 pt-2 md:pt-0">
                <button
                  type="button"
                  onClick={() => onOpenTicketDrawer(t.id)}
                  className="py-1.5 px-3 rounded-xl bg-canvas border border-line hover:bg-surface text-ink text-xs font-bold transition-colors press-fx inline-flex items-center gap-1"
                >
                  <ExternalLink className="w-3 h-3 text-ink-subtle" />
                  <span>Inspect Log</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenWorkbenchForTicket(t.id)}
                  className="py-1.5 px-3 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold transition-colors press-fx flex items-center gap-1"
                >
                  <span>Open in Bench</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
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
