import React, { useMemo } from 'react';
import { CalendarDays, Clock, ArrowRight, UserCheck, MessageSquare, Copy, Check } from 'lucide-react';
import type { Ticket } from '../../../types/ticket';
import { StatusBadge } from '../../../components/common/StatusBadge';
import {
  formatManilaCreatedTime,
  getManilaDateHeadingMeta,
  getManilaDateKey,
} from '../../../utils/timeFormat';

export interface EmployeeTicketsPanelProps {
  tickets: Ticket[];
  currentEmployeeId?: string | null;
  currentEmployeeName?: string | null;
  onSelectTicket: (id: string) => void;
  onCopyLink: (ticketCode: string, id: string) => void;
  copiedId: string | null;
}

export const EmployeeTicketsPanel: React.FC<EmployeeTicketsPanelProps> = ({
  tickets,
  currentEmployeeId,
  currentEmployeeName,
  onSelectTicket,
  onCopyLink,
  copiedId,
}) => {
  const dateGroups = useMemo(() => {
    const groupsMap = new Map<string, Ticket[]>();
    const sortedTickets = [...tickets].sort((a, b) => {
      const aMs = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const bMs = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      if (!Number.isNaN(aMs) && !Number.isNaN(bMs) && bMs !== aMs) {
        return bMs - aMs;
      }
      return (b.dateStarted || '').localeCompare(a.dateStarted || '');
    });

    for (const t of sortedTickets) {
      const key = getManilaDateKey(t.createdAt, t.dateStarted);
      const list = groupsMap.get(key) ?? [];
      list.push(t);
      groupsMap.set(key, list);
    }

    return Array.from(groupsMap.entries()).sort(([a], [b]) => {
      if (a === 'unknown') return 1;
      if (b === 'unknown') return -1;
      return b.localeCompare(a);
    });
  }, [tickets]);

  if (tickets.length === 0) {
    return (
      <div className="bg-surface border border-line rounded-3xl p-12 text-center space-y-3 shadow-card animate-fade-in">
        <div className="w-12 h-12 rounded-2xl bg-orange-50 dark:bg-orange-500/15 border border-orange-200 dark:border-orange-500/30 text-orange-500 flex items-center justify-center mx-auto">
          <Clock className="w-6 h-6" />
        </div>
        <h3 className="font-bold text-base text-ink">No Tickets Found</h3>
        <p className="text-xs text-ink-subtle max-w-sm mx-auto leading-relaxed">
          You haven&apos;t sent any help requests yet. Switch to <strong>Create Ticket</strong> when you need IT assistance.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {dateGroups.map(([dateKey, groupTickets]) => {
        const heading = getManilaDateHeadingMeta(dateKey);
        return (
          <section key={dateKey} className="space-y-3">
            <div className="flex items-center justify-between gap-2 px-1 pb-1 border-b border-line/70">
              <div className="flex items-center gap-2">
                <CalendarDays className="w-4 h-4 text-orange-500 shrink-0" />
                <h3 className="text-xs sm:text-sm font-bold text-ink">{heading.label}</h3>
                {heading.tag && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-orange-50 dark:bg-orange-500/15 text-orange-600 dark:text-orange-300 border border-orange-200 dark:border-orange-500/30">
                    {heading.tag}
                  </span>
                )}
              </div>
              <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-full bg-surface border border-line text-ink-subtle tabular-nums">
                {groupTickets.length} {groupTickets.length === 1 ? 'ticket' : 'tickets'}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {groupTickets.map((t, idx) => {
                const isOwnTicket =
                  currentEmployeeId && t.employeeId
                    ? t.employeeId === currentEmployeeId
                    : Boolean(currentEmployeeName && t.requestor === currentEmployeeName);
                const isFiledOnBehalf = Boolean(t.reporterName && t.reporterName !== t.requestor);
                const isReporterViewing = Boolean(
                  !isOwnTicket &&
                    isFiledOnBehalf &&
                    currentEmployeeName &&
                    t.reporterName === currentEmployeeName
                );
                const isDelegated = Boolean(!isOwnTicket && !isReporterViewing && (currentEmployeeId || currentEmployeeName));
                const staggerClass = `stagger-${Math.min(6, (idx % 6) + 1)}`;
                const createdTimeLabel = formatManilaCreatedTime(t.createdAt, t.timeStarted);

                return (
                  <div
                    key={t.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => onSelectTicket(t.id)}
                    onKeyDown={(e) => {
                      if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                        e.preventDefault();
                        onSelectTicket(t.id);
                      }
                    }}
                    className={`bg-surface border border-line hover:border-orange-400 rounded-2xl p-5 shadow-card hover:shadow-lg transition-all cursor-pointer press-fx flex flex-col justify-between gap-3.5 card-hover-lift focus:outline-none focus:ring-2 focus:ring-orange-500/40 animate-card-in ${staggerClass}`}
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <span className="font-mono font-bold text-xs text-ink bg-canvas px-2.5 py-1 rounded-lg border border-line tabular-nums">
                            {t.ticketCode}
                          </span>
                          {createdTimeLabel !== '—' && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-mono font-semibold text-ink-subtle tabular-nums">
                              <Clock className="w-3 h-3 text-ink-faint shrink-0" />
                              {createdTimeLabel}
                            </span>
                          )}
                          {isFiledOnBehalf && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-orange-50 dark:bg-orange-500/15 text-orange-700 dark:text-orange-300 border border-orange-200 dark:border-orange-500/30">
                              On behalf of {t.requestor}
                            </span>
                          )}
                          {isDelegated && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-500/30">
                              Delegated
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <StatusBadge status={t.status} />
                          <button
                            type="button"
                            aria-label={`Copy confirmation link for ${t.ticketCode}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              onCopyLink(t.ticketCode, t.id);
                            }}
                            className="p-1.5 rounded-lg text-ink-subtle hover:text-ink hover:bg-canvas transition-colors"
                            title="Copy confirmation link"
                          >
                            {copiedId === t.id ? (
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>

                      <div>
                        <h4 className="text-sm font-bold text-ink">{t.task}</h4>
                        <p className="text-xs text-ink-subtle line-clamp-2 leading-relaxed mt-1">
                          {t.description}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-3 border-t border-line text-[11px] text-ink-subtle">
                      <div className="flex items-center gap-1.5 truncate">
                        <UserCheck className="w-3.5 h-3.5 text-orange-500 shrink-0" />
                        <span className="truncate font-medium">
                          {t.workedBy ? `Helper: ${t.workedBy}` : 'Waiting for IT technician'}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 text-orange-600 dark:text-orange-400 font-bold shrink-0">
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>Details &amp; Chat</span>
                        <ArrowRight className="w-3 h-3 ml-0.5" />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
};
