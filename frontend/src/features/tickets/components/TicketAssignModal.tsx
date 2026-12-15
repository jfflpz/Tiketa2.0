import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { UserCheck, X, AlertTriangle } from 'lucide-react';

export interface TicketAssignModalProps {
  isOpen: boolean;
  ticketCode: string;
  ticketTask: string;
  techName: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export const TicketAssignModal: React.FC<TicketAssignModalProps> = ({
  isOpen,
  ticketCode,
  ticketTask,
  techName,
  onConfirm,
  onCancel,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onCancel]);

  if (!isOpen) return null;

  const modalContent = (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 animate-fade-in">
      <div
        className="fixed inset-0"
        onClick={onCancel}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Confirm Ticket Assignment"
        className="relative w-full max-w-md bg-surface rounded-2xl shadow-2xl border border-line overflow-hidden z-10"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-line bg-canvas">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-orange-500/15 border border-orange-500/20 flex items-center justify-center text-orange-600">
              <UserCheck className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-ink">
                Confirm Ticket Assignment
              </h2>
              <p className="text-[11px] text-ink-subtle font-mono">
                {ticketCode}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close assignment modal"
            className="p-1.5 rounded-lg text-ink-faint hover:text-ink hover:bg-line-subtle transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-5 space-y-4">
          <div className="flex items-start gap-3 p-3.5 bg-orange-50/70 dark:bg-orange-950/30 border border-orange-200/80 dark:border-orange-900/60 rounded-xl text-xs text-ink">
            <AlertTriangle className="w-4 h-4 text-orange-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-ink">Reassigning ticket ownership</p>
              <p className="text-ink-subtle mt-0.5 leading-relaxed">
                Are you sure you want to assign ticket{' '}
                <span className="font-mono font-bold text-ink">{ticketCode}</span> (
                <span className="italic">{ticketTask}</span>) to{' '}
                <span className="font-bold text-orange-600">{techName}</span>?
              </p>
            </div>
          </div>

          <div className="text-xs text-ink-subtle">
            The assigned IT specialist will be notified and this ticket will be transferred to their active queue.
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-line-subtle">
            <button
              type="button"
              onClick={onCancel}
              className="px-4 py-2 text-xs font-semibold text-ink-subtle hover:text-ink hover:bg-canvas border border-transparent hover:border-line rounded-xl transition-all"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={onConfirm}
              className="px-4 py-2 text-xs font-bold text-white bg-orange-500 hover:bg-orange-600 active:scale-95 rounded-xl shadow-xs transition-all flex items-center gap-1.5"
            >
              <UserCheck className="w-3.5 h-3.5" />
              <span>Confirm Assignment</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};
