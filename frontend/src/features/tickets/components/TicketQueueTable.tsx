import React from 'react';
import {
  MapPin,
  Copy,
  Check,
  AlertCircle,
  ExternalLink,
  Clock,
  Link2,
} from 'lucide-react';
import type { Ticket } from '../../../types/ticket';
import type { TeamMember } from '../../../types/team';
import { StatusBadge } from '../../../components/common/StatusBadge';
import { useAppStore } from '../../../store/useAppStore';
import { canEditTicket } from '../../../store/slices/ticketOperationsSlice';
import { sortTicketsSprint5 } from '../../../store/slices/ticketQueueSlice';

export function formatManilaTimestamp(dateString?: string): string {
  if (!dateString) return '—';
  try {
    const d = new Date(dateString);
    if (isNaN(d.getTime())) return dateString;
    return d.toLocaleString('en-US', {
      timeZone: 'Asia/Manila',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return dateString;
  }
}

export interface TicketQueueTableProps {
  tickets: Ticket[];
  isAdmin: boolean;
  isReadOnly?: boolean;
  itTeamMembers: TeamMember[];
  copiedCode: string | null;
  onSelectTicket: (ticketId: string) => void;
  onClaimAndWork: (e: React.MouseEvent, ticket: Ticket) => void;
  onFocusWorkbench: (e: React.MouseEvent, ticket: Ticket) => void;
  onResolveTicket: (e: React.MouseEvent, ticket: Ticket) => void;
  onCopyVerification: (e: React.MouseEvent, ticketCode: string) => void;
  onAssignTicket: (ticketId: string, techName: string, techId: string) => void;
  onLinkRequester?: (ticket: Ticket) => void;
}

const getPriorityBadge = (priority: Ticket['priority']) => {
  switch (priority) {
    case 'Critical':
      return 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30';
    case 'High':
      return 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30';
    case 'Medium':
      return 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30';
    case 'Low':
      return 'bg-zinc-100 text-zinc-600 border-zinc-200 dark:bg-zinc-500/15 dark:text-zinc-300 dark:border-zinc-500/30';
  }
};

export const TicketQueueTable: React.FC<TicketQueueTableProps> = ({
  tickets,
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
  onLinkRequester,
}) => {
  const currentUser = useAppStore((state) => state.currentUser);
  const sortedTickets = sortTicketsSprint5(tickets);
  return (
    <div className="bg-surface border border-line rounded-2xl shadow-card overflow-hidden animate-card-in stagger-2">
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-canvas text-ink-subtle text-[11px] font-bold uppercase tracking-wider border-b border-line">
              <th className="py-3 px-4">Ticket Code</th>
              <th className="py-3 px-3">Date Created</th>
              <th className="py-3 px-3">Mode</th>
              <th className="py-3 px-3">Priority</th>
              <th className="py-3 px-3">Task &amp; Description</th>
              <th className="py-3 px-3">Requestor &amp; Dept</th>
              <th className="py-3 px-3">Terminal Hub</th>
              <th className="py-3 px-3">Assigned Tech</th>
              <th className="py-3 px-3">Status</th>
              <th className="py-3 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-subtle">
            {sortedTickets.length === 0 ? (
              <tr>
                <td colSpan={10} className="py-12 text-center text-ink-subtle">
                  <AlertCircle className="w-6 h-6 mx-auto mb-1.5 text-ink-faint" />
                  <p className="font-bold text-ink text-xs">No matching tickets found</p>
                  <p className="text-[11px] text-ink-subtle mt-0.5">Try clearing your filters or search keywords.</p>
                </td>
              </tr>
            ) : (
              sortedTickets.map((ticket) => (
                <tr
                  key={ticket.id}
                  onClick={() => onSelectTicket(ticket.id)}
                  className="hover:bg-orange-50/40 dark:hover:bg-zinc-800/50 transition-colors cursor-pointer group"
                >
                  {/* Ticket Code */}
                  <td className="py-3 px-4 whitespace-nowrap">
                    <span className="font-mono font-bold text-xs px-2 py-0.5 rounded-lg bg-canvas border border-line text-ink group-hover:bg-orange-500 group-hover:text-white group-hover:border-orange-500 transition-colors shrink-0 whitespace-nowrap inline-block">
                      {ticket.ticketCode}
                    </span>
                  </td>

                  {/* Date Created (Asia/Manila) */}
                  <td className="py-3 px-3 whitespace-nowrap text-ink-subtle font-mono text-[11px]">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3 h-3 text-ink-faint" />
                      <span>{formatManilaTimestamp(ticket.createdAt || (ticket as any).created_at)}</span>
                    </span>
                  </td>

                  {/* Mode */}
                  <td className="py-3 px-3 whitespace-nowrap">
                    <span
                      className={`font-mono text-[10px] font-bold px-1.5 py-0.5 rounded ${
                        ticket.mode === 'SITE'
                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300'
                          : 'bg-blue-100 text-blue-800 dark:bg-sky-500/15 dark:text-sky-300'
                      }`}
                    >
                      {ticket.mode}
                    </span>
                  </td>

                  {/* Priority */}
                  <td className="py-3 px-3 whitespace-nowrap">
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${getPriorityBadge(
                        ticket.priority
                      )}`}
                    >
                      {ticket.priority}
                    </span>
                  </td>

                  {/* Task & Description */}
                  <td className="py-3 px-3 max-w-xs">
                    <p className="font-bold text-ink group-hover:text-orange-600 transition-colors truncate">{ticket.task}</p>
                    {ticket.description && (
                      <p className="text-[11px] text-ink-subtle truncate mt-0.5">
                        {ticket.description}
                      </p>
                    )}
                  </td>

                  {/* Requestor & Department */}
                  <td className="py-3 px-3 whitespace-nowrap">
                    <div className="flex items-center gap-1.5">
                      <p className="font-semibold text-ink">{ticket.requestor}</p>
                      {!ticket.requesterId && (
                        <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                          Unlinked
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-ink-faint">{ticket.department}</p>
                  </td>

                  {/* Terminal Hub */}
                  <td className="py-3 px-3 whitespace-nowrap">
                    <span className="inline-flex items-center gap-1 text-ink-muted font-medium">
                      <MapPin className="w-3 h-3 text-orange-500 shrink-0" />
                      <span>{ticket.location}</span>
                    </span>
                  </td>

                  {/* Assigned Tech with Admin Selector */}
                  <td className="py-3 px-3 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                    {isAdmin && ticket.status === 'OPEN' && !ticket.workedById && !ticket.assigned_tech_id && !ticket.workedBy ? (
                      <select
                        aria-label={`Assign IT specialist to ${ticket.ticketCode}`}
                        value=""
                        onChange={(e) => {
                          const tech = itTeamMembers.find((m) => m.id === e.target.value);
                          if (tech) {
                            onAssignTicket(ticket.id, tech.name, tech.id);
                          }
                        }}
                        className="px-2.5 py-1 bg-canvas border border-line rounded-xl text-xs font-semibold text-ink focus:border-orange-500 focus:outline-none cursor-pointer shadow-2xs"
                      >
                        <option value="" disabled>Assign Tech...</option>
                        {itTeamMembers
                          .filter((m) => (m.systemRole === 'it' || m.systemRole === 'intern' || m.systemRole === 'admin') && m.is_active !== false)
                          .map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name}
                            </option>
                          ))}
                      </select>
                    ) : ticket.workedBy ? (
                      <span className="text-ink font-semibold">{ticket.workedBy}</span>
                    ) : (
                      <span className="text-ink-faint italic">Unassigned</span>
                    )}
                  </td>

                  {/* Status */}
                  <td className="py-3 px-3 whitespace-nowrap">
                    <StatusBadge status={ticket.status} size="sm" />
                  </td>

                  {/* Actions */}
                  <td className="py-3 px-4 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                    <div className="flex items-center justify-end gap-1.5">
                      {ticket.status === 'OPEN' && (
                        isReadOnly ? (
                          <span className="text-[11px] font-medium text-ink-subtle bg-canvas border border-line px-2 py-0.5 rounded-lg">
                            Unassigned
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => onClaimAndWork(e, ticket)}
                            className="px-2.5 py-1 rounded-xl bg-orange-500 hover:bg-orange-600 active:scale-95 text-white text-[11px] font-bold transition-all shadow-2xs"
                          >
                            Claim Ticket
                          </button>
                        )
                      )}
                      {ticket.status === 'PROG' && (
                        isReadOnly ? (
                          <span className="text-[11px] font-medium text-ink-subtle bg-canvas border border-line px-2 py-0.5 rounded-lg">
                            Assigned to {ticket.workedBy || 'another technician'}
                          </span>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={(e) => onFocusWorkbench(e, ticket)}
                              className="px-2.5 py-1 rounded-xl bg-surface hover:bg-canvas border border-line text-ink text-[11px] font-semibold transition-colors press-fx"
                            >
                              Workbench
                            </button>
                            {canEditTicket(currentUser, ticket) ? (
                              <button
                                type="button"
                                onClick={(e) => onResolveTicket(e, ticket)}
                                className="px-2.5 py-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold transition-colors press-fx"
                              >
                                Resolve
                              </button>
                            ) : (
                              <span className="text-[11px] font-medium text-ink-subtle bg-canvas border border-line px-2 py-0.5 rounded-lg">
                                Assigned to {ticket.workedBy || 'another technician'}
                              </span>
                            )}
                          </>
                        )
                      )}
                      {ticket.status === 'RESL' && (
                        <button
                          type="button"
                          onClick={(e) => onCopyVerification(e, ticket.ticketCode)}
                          className="px-2.5 py-1 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 text-[11px] font-bold transition-colors inline-flex items-center gap-1 press-fx"
                        >
                          {copiedCode === ticket.ticketCode ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-600" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3 text-amber-700" />
                              <span>Verification</span>
                            </>
                          )}
                        </button>
                      )}
                      {onLinkRequester && !ticket.requesterId && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onLinkRequester(ticket);
                          }}
                          className="px-2 py-1 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 text-[11px] font-bold inline-flex items-center gap-1 transition-colors"
                          aria-label={`Link requester for ${ticket.ticketCode}`}
                        >
                          <Link2 className="w-3 h-3" />
                          <span>Link</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onSelectTicket(ticket.id)}
                        className="p-1.5 rounded-xl text-ink-faint hover:text-orange-600 hover:bg-canvas transition-colors"
                        title="Open 15-Column Job Log Drawer"
                        aria-label="Open 15-Column Job Log Drawer"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
