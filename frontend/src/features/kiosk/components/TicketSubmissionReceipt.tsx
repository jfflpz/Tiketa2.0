import React, { useState } from 'react';
import { CheckCircle2, Copy, Check, Printer, Plus, ListFilter } from 'lucide-react';
import type { Ticket } from '../../../types/ticket';
import { useAppStore } from '../../../store/useAppStore';
import { formatManilaReceiptDateTime } from '../../../utils/timeFormat';

export interface TicketSubmissionReceiptProps {
  ticket: Ticket;
  onReset: () => void;
  onViewTickets: () => void;
}

export const TicketSubmissionReceipt: React.FC<TicketSubmissionReceiptProps> = ({
  ticket,
  onReset,
  onViewTickets,
}) => {
  const copyTicketShareLink = useAppStore((state) => state.copyTicketShareLink);
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const res = await copyTicketShareLink(ticket.ticketCode, undefined, { mode: 'tracking' });
    if (res.success) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div className="bg-surface border border-emerald-200 dark:border-emerald-500/30 rounded-3xl p-6 sm:p-8 shadow-card text-center space-y-6 max-w-2xl mx-auto animate-card-in">
      <div className="w-16 h-16 rounded-full bg-emerald-100/80 dark:bg-emerald-500/20 flex items-center justify-center mx-auto ring-8 ring-emerald-50 dark:ring-emerald-500/10">
        <CheckCircle2 className="w-8 h-8 text-emerald-600 dark:text-emerald-400" />
      </div>

      <div className="space-y-1.5">
        <span className="inline-block text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-500/15 px-3 py-1 rounded-full border border-emerald-200 dark:border-emerald-500/30">
          Help Request Sent!
        </span>
        <h2 className="text-2xl font-black text-ink mt-2">
          Help Request Dispatched
        </h2>
        <p className="text-xs sm:text-sm text-ink-subtle max-w-md mx-auto leading-relaxed">
          Your request is now with IT Support. Save your ticket code below to check updates anytime.
        </p>
      </div>

      <div className="p-4 bg-canvas border border-line rounded-2xl max-w-sm mx-auto space-y-2.5 text-left">
        <div className="flex justify-between items-center text-xs">
          <span className="text-ink-subtle">Ticket Tracking Code:</span>
          <span className="font-mono font-extrabold text-sm text-orange-600 dark:text-orange-400">{ticket.ticketCode}</span>
        </div>
        {ticket.reporterName && (
          <>
            <div className="flex justify-between items-center text-xs">
              <span className="text-ink-subtle">Reported By:</span>
              <span className="font-semibold text-ink">{ticket.reporterName}</span>
            </div>
            <div className="flex justify-between items-center text-xs">
              <span className="text-ink-subtle">On Behalf Of:</span>
              <span className="font-bold text-ink">
                {ticket.requestor}
                {ticket.employeeId ? ` (${ticket.employeeId})` : ''}
              </span>
            </div>
          </>
        )}
        <div className="flex justify-between items-center text-xs">
          <span className="text-ink-subtle">Location &amp; Dept:</span>
          <span className="font-semibold text-ink">{ticket.location} • {ticket.department}</span>
        </div>
        <div className="flex justify-between items-center text-xs">
          <span className="text-ink-subtle">Issue Type:</span>
          <span className="font-bold text-ink">{ticket.task}</span>
        </div>
        <div className="flex justify-between items-center text-xs">
          <span className="text-ink-subtle">Date &amp; Time Submitted:</span>
          <span className="font-mono font-semibold text-ink tabular-nums">
            {formatManilaReceiptDateTime(ticket.createdAt, ticket.dateStarted, ticket.timeStarted)}
          </span>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row flex-wrap items-center justify-center gap-2.5 pt-2">
        <button
          type="button"
          onClick={handleCopy}
          className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-canvas hover:bg-surface border border-line text-xs font-semibold text-ink flex items-center justify-center gap-2 press-fx"
        >
          {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4 text-ink-subtle" />}
          <span>{copied ? 'Link Copied!' : 'Copy Tracking Link'}</span>
        </button>

        <button
          type="button"
          onClick={() => window.print()}
          className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-canvas hover:bg-surface border border-line text-xs font-semibold text-ink flex items-center justify-center gap-2 press-fx"
        >
          <Printer className="w-4 h-4 text-ink-subtle" />
          <span>Print Receipt</span>
        </button>

        <button
          type="button"
          onClick={onViewTickets}
          className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-canvas hover:bg-surface border border-line text-xs font-semibold text-ink flex items-center justify-center gap-2 press-fx"
        >
          <ListFilter className="w-4 h-4 text-ink-subtle" />
          <span>View Ticket</span>
        </button>

        <button
          onClick={onReset}
          className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold flex items-center justify-center gap-2 press-fx shadow-sm"
        >
          <Plus className="w-4 h-4" />
          <span>Report Another Problem</span>
        </button>
      </div>
    </div>
  );
};
