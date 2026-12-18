// @spec FR-VERIF-02: Employee Ticket Details with Interactive Closure Verification Gate
import React from 'react';
import { ArrowLeft, CheckCircle2, Copy, Check, ShieldCheck } from 'lucide-react';
import type { Ticket } from '../../../types/ticket';
import { StatusBadge } from '../../../components/common/StatusBadge';
import { TicketConversation } from './TicketConversation';
import { TicketDelegationsPanel } from '../../../components/tickets/TicketDelegationsPanel';
import { useAppStore } from '../../../store/useAppStore';

export interface EmployeeTicketDetailsProps {
  ticket: Ticket;
  onBack: () => void;
}

export const EmployeeTicketDetails: React.FC<EmployeeTicketDetailsProps> = ({ ticket, onBack }) => {
  const openVerificationModal = useAppStore((state) => state.openVerificationModal);
  const copyTicketShareLink = useAppStore((state) => state.copyTicketShareLink);
  const employeeProfile = useAppStore((state) => state.employeeProfile);
  const employeeMatchToken = useAppStore((state) => state.employeeMatchToken);
  const verifiedTicketCanClose = useAppStore((state) => state.verifiedTicketCanClose);
  const [copied, setCopied] = React.useState(false);

  const isOwnerMatch = employeeProfile
    ? employeeProfile.employeeId && ticket.employeeId
      ? ticket.employeeId === employeeProfile.employeeId
      : ticket.requestor === employeeProfile.fullName
    : false;
  const isReporterViewing = Boolean(
    !isOwnerMatch &&
      ticket.reporterName &&
      employeeProfile &&
      ticket.reporterName === employeeProfile.fullName
  );
  const isDelegatedTicket = Boolean(employeeProfile && !isOwnerMatch && !isReporterViewing);
  const isOwnerWithSession = Boolean(employeeMatchToken && isOwnerMatch);

  const handleCopy = async () => {
    const res = await copyTicketShareLink(ticket.ticketCode, ticket.id, { mode: 'tracking' });
    if (res.success) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const getStepIndex = (status: Ticket['status']) => {
    switch (status) {
      case 'OPEN':
        return 1;
      case 'PROG':
        return 2;
      case 'RESL':
        return 3;
      case 'CLSD':
        return 4;
    }
  };

  const currentStep = getStepIndex(ticket.status);

  return (
    <div className="space-y-4 animate-fade-in">
      {/* Top Bar with Back Button */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-surface border border-line rounded-2xl px-5 py-3 shadow-card">
        <button
          type="button"
          onClick={onBack}
          className="flex items-center gap-1.5 text-xs font-semibold text-ink-subtle hover:text-ink press-fx"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Ticket List</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {ticket.reporterName && (
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-orange-50 text-orange-700 border border-orange-200">
              Submitted On Behalf
            </span>
          )}
          {isDelegatedTicket && (
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
              Delegated Access
            </span>
          )}
          <span className="font-mono font-bold text-xs text-ink">{ticket.ticketCode}</span>
          <StatusBadge status={ticket.status} />
          <button
            type="button"
            aria-label={`Copy share link for ${ticket.ticketCode}`}
            onClick={handleCopy}
            className="p-1 rounded-lg text-ink-subtle hover:text-ink hover:bg-canvas press-fx"
            title="Copy share link"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Verification Action Banner if status === RESL */}
      {ticket.status === 'RESL' && (
        <div className="bg-emerald-50 border border-emerald-200/80 rounded-2xl p-5 shadow-card space-y-3 animate-fade-in">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h3 className="font-bold text-xs text-emerald-950 uppercase tracking-wide">
                IT Support Marked This Issue Resolved
              </h3>
              <p className="text-xs text-emerald-800 leading-relaxed">
                Please verify your equipment (test printing, connection, etc.). If working normally, click below to review and confirm closure.
              </p>
              {ticket.closureDeadlineAt ? (
                <p className="text-[11px] font-medium text-emerald-900">
                  Auto-closes if unconfirmed at: <strong className="font-mono">{new Date(ticket.closureDeadlineAt).toLocaleString()}</strong>
                </p>
              ) : (
                <p className="text-[11px] text-emerald-800">Legacy verification policy (no automatic 1-hour closure deadline).</p>
              )}
            </div>
          </div>

          <div className="pt-1 flex flex-wrap items-center gap-2.5">
            {verifiedTicketCanClose ? (
              <button
                type="button"
                onClick={() => openVerificationModal(ticket.id)}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs flex items-center gap-2 press-fx shadow-sm"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>Review &amp; Verify Closure</span>
              </button>
            ) : (
              <p className="text-[11px] font-medium text-emerald-900 bg-emerald-100/70 border border-emerald-200 rounded-xl px-3 py-1.5">
                Tracking-only delegation — only the requester or a confirmation-enabled delegate can verify closure.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Closure Outcome Banner when status === CLSD */}
      {ticket.status === 'CLSD' && (
        <div
          data-testid="kiosk-closure-outcome"
          className={`rounded-2xl p-4 border shadow-card text-xs space-y-1 ${
            ticket.closureReason === 'auto_closed' || (Boolean(ticket.autoClosedAt) && !ticket.userConfirmedAt)
              ? 'bg-zinc-50 border-zinc-200 text-zinc-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-900'
          }`}
        >
          <div className="font-bold">
            {ticket.closureReason === 'auto_closed' || (Boolean(ticket.autoClosedAt) && !ticket.userConfirmedAt)
              ? 'Auto-Closed (Deadline Elapsed)'
              : ticket.closureReason === 'delegate_confirmed' || Boolean(ticket.confirmedViaDelegationId)
              ? 'Closed via Delegate Confirmation'
              : ticket.closureReason === 'admin_override'
              ? 'Closed via Admin Override'
              : ticket.userConfirmedAt || ticket.closureReason === 'requester_confirmed'
              ? 'Confirmed by Requester'
              : 'Closed'}
          </div>
          {ticket.confirmedBy && (
            <div className="text-[11px]">
              Confirmed by: <strong>{ticket.confirmedBy}</strong>
            </div>
          )}
        </div>
      )}

      {/* Requester Delegation Management (Owner with verified kiosk session) */}
      {isOwnerWithSession && (
        <TicketDelegationsPanel ticketId={ticket.id} canManage={true} compact />
      )}

      {/* 4-Step Progress Indicator */}
      <div className="bg-surface border border-line rounded-2xl p-4 shadow-card">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs font-semibold">
          <div className={`p-2.5 rounded-xl border ${currentStep >= 1 ? 'bg-orange-500 text-white border-orange-500 font-bold' : 'bg-canvas border-line text-ink-faint'}`}>
            1. Registered
          </div>
          <div className={`p-2.5 rounded-xl border ${currentStep >= 2 ? 'bg-orange-500 text-white border-orange-500 font-bold' : 'bg-canvas border-line text-ink-faint'}`}>
            2. In Progress
          </div>
          <div className={`p-2.5 rounded-xl border ${currentStep >= 3 ? 'bg-orange-500 text-white border-orange-500 font-bold' : 'bg-canvas border-line text-ink-faint'}`}>
            3. Resolved
          </div>
          <div className={`p-2.5 rounded-xl border ${currentStep >= 4 ? 'bg-emerald-600 text-white border-emerald-600 font-bold' : 'bg-canvas border-line text-ink-faint'}`}>
            4. Closed
          </div>
        </div>
      </div>

      {/* Ticket Details Summary Card */}
      <div className="bg-surface border border-line rounded-2xl p-5 shadow-card space-y-3">
        <h4 className="text-xs font-bold text-ink uppercase tracking-wider text-ink-subtle">Ticket Details</h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div>
            <span className="text-ink-subtle block text-[11px]">Reported Issue:</span>
            <span className="font-bold text-ink">{ticket.task}</span>
          </div>
          <div>
            <span className="text-ink-subtle block text-[11px]">Location:</span>
            <span className="font-semibold text-ink">{ticket.location} • {ticket.department}</span>
          </div>
          <div>
            <span className="text-ink-subtle block text-[11px]">
              {ticket.reporterName ? 'Requested On Behalf Of:' : 'Requestor:'}
            </span>
            <span className="font-medium text-ink">
              {ticket.requestor} {ticket.employeeId ? `(${ticket.employeeId})` : ''}
            </span>
            {ticket.reporterName && (
              <span className="block text-[11px] text-ink-subtle mt-0.5">
                Reported by: <strong className="text-ink">{ticket.reporterName}</strong>
              </span>
            )}
          </div>
          <div>
            <span className="text-ink-subtle block text-[11px]">Assigned Technician:</span>
            <span className="font-semibold text-brand">{ticket.workedBy || 'Waiting for IT Staff'}</span>
          </div>
        </div>
        <div className="pt-2 border-t border-line/60">
          <span className="text-ink-subtle block text-[11px]">Notes:</span>
          <p className="text-xs text-ink leading-relaxed mt-0.5">{ticket.description}</p>
        </div>
      </div>

      {/* Two-Way Live Chat Component */}
      <TicketConversation ticket={ticket} />
    </div>
  );
};
