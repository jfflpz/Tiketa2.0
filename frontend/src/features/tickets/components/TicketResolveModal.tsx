import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, X, Wrench, Radio, ShieldCheck, Loader2 } from 'lucide-react';
import type { Ticket, SupportMode } from '../../../types/ticket';
import { useAppStore } from '../../../store/useAppStore';
import { ticketsApi } from '../../../api/client';

export interface TicketResolveModalProps {
  ticket: Ticket | null;
  onClose: () => void;
}

export const TicketResolveModal: React.FC<TicketResolveModalProps> = ({
  ticket,
  onClose,
}) => {
  const updateTicketStatusApi = useAppStore((state) => state.updateTicketStatusApi);
  const fetchQueueApi = useAppStore((state) => state.fetchQueueApi);
  const addToast = useAppStore((state) => state.addToast);

  const [mode, setMode] = useState<SupportMode>(ticket?.mode || 'SITE');
  const [resolutionNotes, setResolutionNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    setMode(ticket?.mode || 'SITE');
    setResolutionNotes('');
  }, [ticket?.id, ticket?.mode]);

  useEffect(() => {
    if (!ticket) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [ticket, isSubmitting, onClose]);

  if (!ticket) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);

    try {
      // If resolution notes were entered, save them to the service record first
      if (resolutionNotes.trim() && !ticket.id.startsWith('t-') && !ticket.id.startsWith('tracked-')) {
        try {
          await ticketsApi.updateServiceRecord(ticket.id, {
            resolution_notes: resolutionNotes.trim(),
          });
        } catch {
          // Continue to resolve status even if service record optional update fails
        }
      }

      const success = await updateTicketStatusApi(ticket.id, 'RESL', mode);
      if (success) {
        await fetchQueueApi();
        onClose();
      }
    } catch (err: unknown) {
      addToast('Resolution Error', 'Failed to mark ticket as resolved', 'warning');
    } finally {
      setIsSubmitting(false);
    }
  };

  const modalContent = (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 animate-fade-in">
      <div
        className="fixed inset-0"
        onClick={() => !isSubmitting && onClose()}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Mark Ticket Resolved"
        className="relative w-full max-w-lg bg-surface rounded-2xl shadow-2xl border border-line overflow-hidden z-10"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-line bg-canvas">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-emerald-500/15 border border-emerald-500/20 flex items-center justify-center text-emerald-600">
              <CheckCircle2 className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-ink">
                Mark Ticket Resolved
              </h2>
              <p className="text-[11px] text-ink-subtle font-mono">
                {ticket.ticketCode} • {ticket.task}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Close resolve modal"
            className="p-1.5 rounded-lg text-ink-faint hover:text-ink hover:bg-line-subtle transition-colors disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content Form */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {/* Ticket Context Pill */}
          <div className="p-3 bg-canvas rounded-xl border border-line text-xs space-y-1">
            <div className="flex justify-between text-ink-subtle">
              <span>Requestor:</span>
              <strong className="text-ink">{ticket.requestor} ({ticket.department})</strong>
            </div>
            <div className="flex justify-between text-ink-subtle">
              <span>Terminal Hub:</span>
              <strong className="text-ink">{ticket.location}</strong>
            </div>
            {ticket.workedBy && (
              <div className="flex justify-between text-ink-subtle">
                <span>Assigned Tech:</span>
                <strong className="text-orange-600">{ticket.workedBy}</strong>
              </div>
            )}
          </div>

          {/* Mode Selection */}
          <div>
            <label className="block text-xs font-bold text-ink mb-1.5">
              Service Delivery Mode <span className="text-rose-500">*</span>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setMode('SITE')}
                className={`flex items-center gap-2 p-3 rounded-xl border text-xs font-semibold transition-all ${
                  mode === 'SITE'
                    ? 'border-orange-500 bg-orange-50/60 dark:bg-orange-950/30 text-ink shadow-2xs'
                    : 'border-line bg-canvas text-ink-subtle hover:text-ink'
                }`}
              >
                <Wrench className={`w-4 h-4 ${mode === 'SITE' ? 'text-orange-600' : 'text-ink-faint'}`} />
                <div className="text-left">
                  <p className="font-bold">On-Site Service</p>
                  <p className="text-[10px] text-ink-faint">At terminal bench/desk</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setMode('REM')}
                className={`flex items-center gap-2 p-3 rounded-xl border text-xs font-semibold transition-all ${
                  mode === 'REM'
                    ? 'border-orange-500 bg-orange-50/60 dark:bg-orange-950/30 text-ink shadow-2xs'
                    : 'border-line bg-canvas text-ink-subtle hover:text-ink'
                }`}
              >
                <Radio className={`w-4 h-4 ${mode === 'REM' ? 'text-orange-600' : 'text-ink-faint'}`} />
                <div className="text-left">
                  <p className="font-bold">Remote Support</p>
                  <p className="text-[10px] text-ink-faint">AnyDesk / Phone / Viber</p>
                </div>
              </button>
            </div>
          </div>

          {/* Optional Resolution Notes */}
          <div>
            <label htmlFor="resolve-notes" className="block text-xs font-bold text-ink mb-1">
              Resolution Summary &amp; Actions Taken <span className="text-ink-faint text-[11px] font-normal">(Optional)</span>
            </label>
            <textarea
              id="resolve-notes"
              rows={3}
              value={resolutionNotes}
              onChange={(e) => setResolutionNotes(e.target.value)}
              placeholder="e.g., Replaced thermal paste, ran PMS diagnostics, verified POS printer communication..."
              className="w-full p-2.5 bg-canvas border border-line rounded-xl text-xs text-ink placeholder:text-ink-faint focus:outline-none focus:border-orange-500 resize-none"
            />
          </div>

          {/* Verification Warning Note */}
          <div className="flex items-start gap-2 p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/60 text-[11px] text-amber-900 dark:text-amber-300">
            <ShieldCheck className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <p>
              Transitioning to <strong>Resolved (RESL)</strong> locks active bench timer and issues a closure verification token for the employee to sign off.
            </p>
          </div>

          {/* Actions */}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-line-subtle">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2 rounded-xl text-xs font-bold text-ink-subtle hover:text-ink hover:bg-canvas transition-colors disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white text-xs font-bold shadow-sm transition-all disabled:opacity-50"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Saving Resolution...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Confirm Resolution</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};
