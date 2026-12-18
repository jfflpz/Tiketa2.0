import React from 'react';
import {
  UserCheck,
  CheckCircle2,
  Clock,
  MessageSquare,
  ArrowRight,
  Copy,
  Check,
  Wrench,
} from 'lucide-react';
import type { Ticket } from '../../../types/ticket';
import type { TeamMember } from '../../../types/team';
import { useAppStore } from '../../../store/useAppStore';
import { canEditTicket } from '../../../store/slices/ticketOperationsSlice';
import { sortTicketsSprint5 } from '../../../store/slices/ticketQueueSlice';
import { formatManilaTimestamp } from './TicketQueueTable';
import { formatDurationHMS } from '../../../utils/timeFormat';

export interface TicketQueueKanbanBoardProps {
  openTickets: Ticket[];
  progTickets: Ticket[];
  reslTickets: Ticket[];
  isAdmin: boolean;
  isReadOnly?: boolean;
  itTeamMembers: TeamMember[];
  copiedCode: string | null;
  onSelectTicket: (ticketId: string) => void;
  onClaimAndWork: (e: React.MouseEvent, ticket: Ticket) => void;
  onFocusWorkbench: (e: React.MouseEvent, ticket: Ticket) => void;
  onResolveTicket: (ticket: Ticket) => void;
  onCopyVerification: (e: React.MouseEvent, ticketCode: string) => void;
  onAssignTicket: (ticketId: string, techName: string, techId: string) => void;
}

const getPriorityBadge = (priority: Ticket['priority']) => {
  switch (priority) {
    case 'Critical':
      return 'bg-rose-50 text-rose-700 border-rose-200';
    case 'High':
      return 'bg-amber-50 text-amber-700 border-amber-200';
    case 'Medium':
      return 'bg-sky-50 text-sky-700 border-sky-200';
    case 'Low':
      return 'bg-zinc-100 text-zinc-600 border-zinc-200';
  }
};

export const TicketQueueKanbanBoard: React.FC<TicketQueueKanbanBoardProps> = ({
  openTickets,
  progTickets,
  reslTickets,
  isAdmin,
  isReadOnly = false,
  itTeamMembers,
  copiedCode,
  onSelectTicket,
  onClaimAndWork,
  onFocusWorkbench,
  onResolveTicket,
  onCopyVerification,
  onAssignTicket,
}) => {
  const currentUser = useAppStore((state) => state.currentUser);
  const sortedOpen = sortTicketsSprint5(openTickets);
  const sortedProg = sortTicketsSprint5(progTickets);
  const sortedResl = sortTicketsSprint5(reslTickets);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
      {/* COLUMN 1: UNASSIGNED POOL (OPEN) */}
      <div className="bg-surface border border-line rounded-2xl p-4 shadow-card flex flex-col space-y-3 animate-card-in stagger-1">
        <div className="flex items-center justify-between pb-2.5 border-b border-line-subtle">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-ink">
              1. Unassigned Pool (OPEN)
            </h3>
          </div>
          <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200/70 text-xs font-bold tabular-nums">
            {sortedOpen.length}
          </span>
        </div>

        <div className="space-y-3 flex-1 overflow-y-auto max-h-[calc(100vh-300px)] pr-0.5">
          {sortedOpen.length === 0 ? (
            <div className="p-8 text-center text-xs text-ink-subtle bg-canvas/50 rounded-xl border border-dashed border-line">
              <CheckCircle2 className="w-6 h-6 mx-auto mb-1 text-emerald-500" />
              <p className="font-bold text-ink">Zero unassigned tickets!</p>
              <p className="text-[11px] mt-0.5">All submitted tickets have been claimed.</p>
            </div>
          ) : (
            sortedOpen.map((t) => (
              <div
                key={t.id}
                onClick={() => onSelectTicket(t.id)}
                className="p-3.5 rounded-xl bg-canvas/70 hover:bg-orange-50/40 dark:hover:bg-zinc-800/60 border border-line hover:border-orange-300 space-y-2.5 cursor-pointer transition-all duration-150 group card-hover-lift"
              >
                <button
                  type="button"
                  aria-label={`Inspect ticket ${t.ticketCode}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectTicket(t.id);
                  }}
                  className="w-full text-left space-y-2.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40 rounded-lg"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-lg bg-surface border border-line text-ink group-hover:bg-orange-500 group-hover:text-white group-hover:border-orange-500 transition-colors">
                      {t.ticketCode}
                    </span>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${getPriorityBadge(
                        t.priority
                      )}`}
                    >
                      {t.priority}
                    </span>
                  </div>

                  <div className="flex items-center gap-1 text-[11px] text-ink-subtle font-mono">
                    <Clock className="w-3 h-3 text-ink-faint" />
                    <span>{formatManilaTimestamp(t.createdAt || (t as any).created_at)}</span>
                  </div>

                  <div>
                    <p className="text-xs font-bold text-ink group-hover:text-orange-600 transition-colors">{t.task}</p>
                    <p className="text-[11px] text-ink-subtle line-clamp-2 mt-0.5">
                      {t.description}
                    </p>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-ink-subtle pt-1.5 border-t border-line-subtle">
                    <span>
                      <strong className="text-ink">{t.location}</strong> • {t.requestor}
                    </span>
                    <span className="inline-flex items-center gap-1 text-orange-600 font-semibold">
                      <MessageSquare className="w-3 h-3" />
                      {t.messages?.length ?? 0}
                    </span>
                  </div>
                </button>

                {isAdmin ? (
                  <div className="pt-2 border-t border-line-subtle space-y-2" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={(e) => onClaimAndWork(e, t)}
                      className="w-full py-2 px-3 rounded-xl bg-orange-500 hover:bg-orange-600 active:scale-95 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-2xs transition-all"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      <span>Claim Ticket</span>
                    </button>
                    <div>
                      <label htmlFor={`kanban-dispatch-${t.id}`} className="text-[10px] font-bold uppercase tracking-wider text-ink-faint block mb-1">
                        Or Assign IT Specialist:
                      </label>
                      <select
                        id={`kanban-dispatch-${t.id}`}
                        aria-label={`Assign IT specialist to ${t.ticketCode}`}
                        value=""
                        onChange={(e) => {
                          const tech = itTeamMembers.find((m) => m.id === e.target.value);
                          if (tech) onAssignTicket(t.id, tech.name, tech.id);
                        }}
                        className="w-full px-2.5 py-1.5 bg-surface border border-line rounded-xl text-xs font-semibold text-ink focus:border-orange-500 focus:outline-none"
                      >
                        <option value="" disabled>Dispatch Tech...</option>
                        {itTeamMembers
                          .filter((m) => (m.systemRole === 'it' || m.systemRole === 'intern' || m.systemRole === 'admin') && m.is_active !== false)
                          .map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name}
                            </option>
                          ))}
                      </select>
                    </div>
                  </div>
                ) : isReadOnly ? (
                  <div className="text-[11px] font-medium text-ink-subtle bg-surface border border-line px-2.5 py-1.5 rounded-xl text-center">
                    Unassigned — click to inspect
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={(e) => onClaimAndWork(e, t)}
                    className="w-full py-2 px-3 rounded-xl bg-orange-500 hover:bg-orange-600 active:scale-95 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-2xs transition-all"
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>Claim Ticket</span>
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {/* COLUMN 2: ACTIVE REPAIRS (PROG) */}
      <div className="bg-surface border border-line rounded-2xl p-4 shadow-card flex flex-col space-y-3 animate-card-in stagger-2">
        <div className="flex items-center justify-between pb-2.5 border-b border-line-subtle">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-indigo-600 animate-pulse" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-ink">
              2. Active Repairs (PROG)
            </h3>
          </div>
          <span className="px-2 py-0.5 rounded-full bg-orange-50 text-orange-700 border border-orange-200/70 text-xs font-bold tabular-nums">
            {sortedProg.length}
          </span>
        </div>

        <div className="space-y-3 flex-1 overflow-y-auto max-h-[calc(100vh-300px)] pr-0.5">
          {sortedProg.length === 0 ? (
            <div className="p-8 text-center text-xs text-ink-subtle bg-canvas/50 rounded-xl border border-dashed border-line">
              <Wrench className="w-6 h-6 mx-auto mb-1 text-ink-faint" />
              <p className="font-bold text-ink">No tickets in progress</p>
              <p className="text-[11px] mt-0.5">Claim an open ticket from column 1.</p>
            </div>
          ) : (
            sortedProg.map((t) => (
              <div
                key={t.id}
                onClick={() => onSelectTicket(t.id)}
                className="p-3.5 rounded-xl bg-canvas/70 hover:bg-orange-50/40 dark:hover:bg-zinc-800/60 border border-line hover:border-orange-300 space-y-2.5 cursor-pointer transition-all duration-150 group card-hover-lift"
              >
                <button
                  type="button"
                  aria-label={`Inspect ticket ${t.ticketCode}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectTicket(t.id);
                  }}
                  className="w-full text-left space-y-2.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40 rounded-lg"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-lg bg-surface border border-line text-ink group-hover:bg-orange-500 group-hover:text-white group-hover:border-orange-500 transition-colors">
                      {t.ticketCode}
                    </span>
                    <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-md bg-surface border border-line text-ink-muted">
                      {t.mode === 'SITE' ? 'On-Site' : 'Remote'}
                    </span>
                  </div>

                  <div className="flex items-center gap-1 text-[11px] text-ink-subtle font-mono">
                    <Clock className="w-3 h-3 text-ink-faint" />
                    <span>{formatManilaTimestamp(t.createdAt || (t as any).created_at)}</span>
                  </div>

                  <div>
                    <p className="text-xs font-bold text-ink group-hover:text-orange-600 transition-colors">{t.task}</p>
                    <p className="text-[11px] text-ink-subtle line-clamp-2 mt-0.5">
                      {t.description}
                    </p>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-ink-subtle pt-1.5 border-t border-line-subtle">
                    <span>
                      <strong className="text-ink">{t.location}</strong> • {t.department}
                    </span>
                    <span className="text-orange-600 font-semibold truncate max-w-[120px]">
                      {t.workedBy ?? 'Assigned'}
                    </span>
                  </div>
                </button>

                {!isReadOnly && canEditTicket(currentUser, t) ? (
                  <div
                    className="grid grid-cols-2 gap-2 pt-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={(e) => onFocusWorkbench(e, t)}
                      className="py-1.5 px-2.5 rounded-xl bg-surface hover:bg-canvas text-ink border border-line text-xs font-semibold transition-colors active:scale-95"
                    >
                      Workbench ({t.messages?.length ?? 0})
                    </button>
                    <button
                      type="button"
                      onClick={() => onResolveTicket(t)}
                      className="py-1.5 px-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1 shadow-2xs transition-colors active:scale-95"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Resolve</span>
                    </button>
                  </div>
                ) : (
                  <div
                    className="flex items-center justify-between gap-2 pt-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={(e) => onFocusWorkbench(e, t)}
                      className="flex-1 py-1.5 px-2.5 rounded-xl bg-surface hover:bg-canvas text-ink border border-line text-xs font-semibold transition-colors active:scale-95 text-center"
                    >
                      Workbench ({t.messages?.length ?? 0})
                    </button>
                    <span className="text-[11px] font-medium text-ink-subtle bg-surface border border-line px-2 py-1 rounded-lg text-center">
                      Assigned to {t.workedBy || 'another technician'}
                    </span>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {/* COLUMN 3: PENDING SIGN-OFF (RESL) */}
      <div className="bg-surface border border-line rounded-2xl p-4 shadow-card flex flex-col space-y-3 animate-card-in stagger-3">
        <div className="flex items-center justify-between pb-2.5 border-b border-line-subtle">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-ink">
              3. Pending Sign-Off (RESL)
            </h3>
          </div>
          <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200/70 text-xs font-bold tabular-nums">
            {sortedResl.length}
          </span>
        </div>

        <div className="space-y-3 flex-1 overflow-y-auto max-h-[calc(100vh-300px)] pr-0.5">
          {sortedResl.length === 0 ? (
            <div className="p-8 text-center text-xs text-ink-subtle bg-canvas/50 rounded-xl border border-dashed border-line">
              <Clock className="w-6 h-6 mx-auto mb-1 text-ink-faint" />
              <p className="font-bold text-ink">No pending verifications</p>
              <p className="text-[11px] mt-0.5">Resolved tickets waiting for employee sign-off show here.</p>
            </div>
          ) : (
            sortedResl.map((t) => (
              <div
                key={t.id}
                onClick={() => onSelectTicket(t.id)}
                className="p-3.5 rounded-xl bg-amber-50/40 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-900/60 hover:border-amber-400 space-y-2.5 cursor-pointer transition-all duration-150 group card-hover-lift"
              >
                <button
                  type="button"
                  aria-label={`Inspect ticket ${t.ticketCode}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectTicket(t.id);
                  }}
                  className="w-full text-left space-y-2.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40 rounded-lg"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-lg bg-surface border border-amber-200 text-ink group-hover:bg-amber-600 group-hover:text-white transition-colors">
                      {t.ticketCode}
                    </span>
                    <span className="text-[10px] font-mono font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-md">
                      {t.duration != null ? `${formatDurationHMS(Number(t.duration))} logged` : 'Resolved'}
                    </span>
                  </div>

                  <div className="flex items-center gap-1 text-[11px] text-ink-subtle font-mono">
                    <Clock className="w-3 h-3 text-ink-faint" />
                    <span>{formatManilaTimestamp(t.createdAt || (t as any).created_at)}</span>
                  </div>

                  <div>
                    <p className="text-xs font-bold text-ink">{t.task}</p>
                    <p className="text-[11px] text-ink-subtle mt-0.5 truncate">
                      Repaired by <strong className="text-ink">{t.workedBy ?? 'IT'}</strong> • Awaiting {t.requestor} sign-off
                    </p>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-ink-subtle pt-1.5 border-t border-amber-200/60">
                    <span>{t.location}</span>
                    <span className="text-amber-700 font-semibold">Awaiting Verification</span>
                  </div>
                </button>

                <div
                  className="grid grid-cols-2 gap-2 pt-1"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={(e) => onCopyVerification(e, t.ticketCode)}
                    className="py-1.5 px-2 rounded-xl bg-surface hover:bg-amber-50 text-amber-800 border border-amber-300 text-xs font-bold inline-flex items-center justify-center gap-1 transition-colors active:scale-95"
                  >
                    {copiedCode === t.ticketCode ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Copied!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy Link</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectTicket(t.id)}
                    className="py-1.5 px-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold inline-flex items-center justify-center gap-1 transition-colors active:scale-95"
                  >
                    <span>Drawer</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
