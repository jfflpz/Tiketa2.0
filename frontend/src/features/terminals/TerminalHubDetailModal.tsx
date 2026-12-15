import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Building2,
  Inbox,
  Clock,
  ExternalLink,
  Flame,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import type { HubSummaryOut } from '../../api/client';
import { HubDepartmentsTab } from './components/modal/HubDepartmentsTab';
import { HubActiveTicketsTab } from './components/modal/HubActiveTicketsTab';
import { HubResolutionHistoryTab } from './components/modal/HubResolutionHistoryTab';

interface TerminalHubDetailModalProps {
  hub: HubSummaryOut | null;
  onClose: () => void;
  onRefreshHubs?: () => void;
}

type ModalTab = 'DEPARTMENTS' | 'ACTIVE_TICKETS' | 'HISTORY';

export const TerminalHubDetailModal: React.FC<TerminalHubDetailModalProps> = ({
  hub,
  onClose,
  onRefreshHubs,
}) => {
  const tickets = useAppStore((state) => state.tickets);
  const selectedTicketId = useAppStore((state) => state.selectedTicketId);
  const setSelectedTicketId = useAppStore((state) => state.setSelectedTicketId);
  const setActiveWorkbenchTicketId = useAppStore((state) => state.setActiveWorkbenchTicketId);
  const setActiveView = useAppStore((state) => state.setActiveView);
  const setLocationFilter = useAppStore((state) => state.setLocationFilter);
  const setQueueFilter = useAppStore((state) => state.setQueueFilter);
  const setSearchQuery = useAppStore((state) => state.setSearchQuery);
  const setQuickIntakeOpen = useAppStore((state) => state.setQuickIntakeOpen);

  const [activeTab, setActiveTab] = useState<ModalTab>('DEPARTMENTS');

  const modalRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previousActiveElement = useRef<HTMLElement | null>(null);

  const hubKey = hub?.id ?? hub?.code ?? null;

  // Focus trap and restoration on opening and closing
  useEffect(() => {
    if (!hubKey) return;
    previousActiveElement.current = document.activeElement as HTMLElement | null;
    closeButtonRef.current?.focus();

    return () => {
      if (previousActiveElement.current && document.body.contains(previousActiveElement.current)) {
        previousActiveElement.current.focus();
      } else {
        document.querySelector<HTMLElement>('[role="button"][tabindex="0"]')?.focus();
      }
    };
  }, [hubKey]);

  const handleFocusContainment = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      // If drawer is open on top of the modal, let the drawer contain focus
      if (selectedTicketId) return;

      if (e.key === 'Tab' && modalRef.current) {
        const focusable = modalRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];

        if (e.shiftKey) {
          if (document.activeElement === first) {
            e.preventDefault();
            last.focus();
          }
        } else {
          if (document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
      }
    },
    [selectedTicketId]
  );

  // Handle ESC key to close modal (only if ticket drawer is not currently open)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (selectedTicketId) {
          return;
        }
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, selectedTicketId]);

  if (!hub) return null;

  // Filter local preview tickets matching this station for department tab
  const hubTickets = tickets.filter((t) => t.locationCode === hub.code);
  const activeTickets = hubTickets.filter((t) => t.status !== 'CLSD');

  const handleOpenTicketDrawer = (ticketId: string) => {
    setSelectedTicketId(ticketId);
  };

  const handleOpenWorkbenchForTicket = (ticketId: string) => {
    // Explicit claiming: opening a ticket in workbench does not claim it automatically
    setActiveWorkbenchTicketId(ticketId);
    setActiveView('workbench');
    onClose();
  };

  const handleFilterInTicketLists = () => {
    setSearchQuery('');
    setQueueFilter('ALL');
    setLocationFilter(hub.code);
    setActiveView('tickets');
    onClose();
  };

  const handleQuickIntake = () => {
    setQuickIntakeOpen(true);
    onRefreshHubs?.();
    onClose();
  };

  const modalContent = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-zinc-900/60 backdrop-blur-sm
      animate-fade-in overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="terminal-hub-title"
    >
      <div
        ref={modalRef}
        onKeyDown={handleFocusContainment}
        className="bg-surface rounded-3xl w-full max-w-4xl max-h-[88vh] flex flex-col shadow-2xl border border-line overflow-hidden my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="p-4 sm:p-6 border-b border-line flex items-start justify-between gap-3 sm:gap-4 bg-gradient-to-r from-orange-50/50 via-surface to-surface dark:from-orange-500/10 dark:via-surface dark:to-surface shrink-0">
          <div className="flex items-start gap-4 min-w-0">
            <div className="w-12 h-12 rounded-2xl bg-orange-500 text-white font-mono font-extrabold text-base flex items-center justify-center shadow-md shadow-orange-500/20 shrink-0">
              {hub.code}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 id="terminal-hub-title" className="text-lg font-bold text-ink">
                  {hub.name} Location
                </h2>
                <span className="font-mono text-xs px-2 py-0.5 rounded-md bg-canvas border border-line text-ink-subtle font-semibold">
                  Station Code: {hub.code}
                </span>
              </div>

              {/* Station Workload Summary Bar */}
              <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs tabular-nums">
                <span className="px-2.5 py-1 rounded-xl bg-sky-50 dark:bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-500/30 font-semibold flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-sky-500" />
                  Open: <strong>{hub.open_count}</strong>
                </span>
                <span className="px-2.5 py-1 rounded-xl bg-orange-50 dark:bg-orange-500/15 text-orange-700 dark:text-orange-300 border border-orange-200 dark:border-orange-500/30 font-semibold flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-orange-500" />
                  In Progress: <strong>{hub.in_progress_count}</strong>
                </span>
                <span className="px-2.5 py-1 rounded-xl bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-500/30 font-semibold flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                  Awaiting Conf: <strong>{hub.resolved_count}</strong>
                </span>
                <span className="px-2.5 py-1 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30 font-semibold flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  Closed This Month: <strong>{hub.closed_this_month_count}</strong>
                </span>
                {hub.top_issue_task_name && (
                  <span className="px-2.5 py-1 rounded-xl bg-canvas border border-line text-ink font-medium flex items-center gap-1.5">
                    <Flame className="w-3.5 h-3.5 text-orange-500" />
                    Top Issue (30d): <strong>{hub.top_issue_task_name}</strong> ({hub.top_issue_count})
                  </span>
                )}
              </div>
            </div>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close station modal"
            className="p-2 rounded-xl text-ink-subtle hover:text-ink hover:bg-canvas transition-colors press-fx shrink-0 focus:outline-none focus:ring-2 focus:ring-orange-400"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="flex border-b border-line px-6 bg-canvas/60 shrink-0 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('DEPARTMENTS')}
            className={`py-3 px-4 text-xs font-bold border-b-2 flex items-center gap-2 transition-all ${
              activeTab === 'DEPARTMENTS'
                ? 'border-orange-500 text-orange-600 bg-surface'
                : 'border-transparent text-ink-subtle hover:text-ink'
            }`}
          >
            <Building2 className="w-4 h-4" />
            <span>Operating Departments ({hub.departments.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('ACTIVE_TICKETS')}
            className={`py-3 px-4 text-xs font-bold border-b-2 flex items-center gap-2 transition-all ${
              activeTab === 'ACTIVE_TICKETS'
                ? 'border-orange-500 text-orange-600 bg-surface'
                : 'border-transparent text-ink-subtle hover:text-ink'
            }`}
          >
            <Inbox className="w-4 h-4" />
            <span>Active Tickets ({hub.total_active_count})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('HISTORY')}
            className={`py-3 px-4 text-xs font-bold border-b-2 flex items-center gap-2 transition-all ${
              activeTab === 'HISTORY'
                ? 'border-orange-500 text-orange-600 bg-surface'
                : 'border-transparent text-ink-subtle hover:text-ink'
            }`}
          >
            <Clock className="w-4 h-4" />
            <span>Resolution History</span>
          </button>
        </div>

        {/* Modal Scrollable Body */}
        <div className="p-4 sm:p-6 overflow-y-auto flex-1 min-h-0">
          {activeTab === 'DEPARTMENTS' && (
            <HubDepartmentsTab
              hubName={hub.name}
              departments={hub.departments}
              activeTickets={activeTickets}
              onOpenTicketDrawer={handleOpenTicketDrawer}
            />
          )}

          {activeTab === 'ACTIVE_TICKETS' && (
            <HubActiveTicketsTab
              hubId={hub.id}
              hubName={hub.name}
              totalActiveCount={hub.total_active_count}
              onOpenTicketDrawer={handleOpenTicketDrawer}
              onOpenWorkbenchForTicket={handleOpenWorkbenchForTicket}
              onQuickIntake={handleQuickIntake}
            />
          )}

          {activeTab === 'HISTORY' && (
            <HubResolutionHistoryTab
              hubId={hub.id}
              hubName={hub.name}
              onOpenTicketDrawer={handleOpenTicketDrawer}
            />
          )}
        </div>

        {/* Modal Footer */}
        <div className="p-4 border-t border-line bg-canvas/70 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-[11px] text-ink-subtle">
            Workload totals reflect all active tickets across terminal departments.
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleFilterInTicketLists}
              className="py-2 px-3.5 rounded-xl bg-surface border border-line hover:bg-orange-50 dark:hover:bg-orange-500/15 hover:text-orange-600 hover:border-orange-300 text-ink text-xs font-bold transition-colors press-fx inline-flex items-center gap-1.5"
            >
              <span>View In Full Ticket Lists</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="py-2 px-4 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold transition-colors press-fx"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );

    if (typeof document !== 'undefined' && import.meta.env.NODE_ENV !== 'test') {
    return createPortal(modalContent, document.body);
  }

  return modalContent;
};
