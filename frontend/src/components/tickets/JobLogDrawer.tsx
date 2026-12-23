// @spec SR-03: Slide-out 15-Column Canonical Job Log Drawer, Repair Controls & Two-Way Employee Chat
// @spec FR-VERIF-02: Closure Verification Modal Gate
import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  RotateCcw,
  Clock,
  UserCheck,
  Wrench,
  Copy,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { canEditTicket } from '../../store/slices/ticketOperationsSlice';
import { ticketsApi } from '../../api/client';
import { JobLogDrawerHeader } from './drawer/JobLogDrawerHeader';
import { JobLogDrawerChat } from './drawer/JobLogDrawerChat';
import { JobLogDrawerRecordForm } from './drawer/JobLogDrawerRecordForm';
import { JobLogDrawerTimeline } from './drawer/JobLogDrawerTimeline';
import { TicketDelegationsPanel } from './TicketDelegationsPanel';
import { ReassignRequesterPanel } from './ReassignRequesterPanel';

export const JobLogDrawer: React.FC = () => {
  const tickets = useAppStore((state) => state.tickets);
  const selectedTicketId = useAppStore((state) => state.selectedTicketId);
  const setSelectedTicketId = useAppStore((state) => state.setSelectedTicketId);
  const inspectedTicket = useAppStore((state) => state.inspectedTicket);
  const isInspectingTicket = useAppStore((state) => state.isInspectingTicket);
  const inspectTicketError = useAppStore((state) => state.inspectTicketError);
  const currentUser = useAppStore((state) => state.currentUser);
  const claimTicketApi = useAppStore((state) => state.claimTicketApi);
  const updateTicketStatusApi = useAppStore((state) => state.updateTicketStatusApi);
  const fetchTicketCommentsApi = useAppStore((state) => state.fetchTicketCommentsApi);
  const sendTicketMessageApi = useAppStore((state) => state.sendTicketMessageApi);
  const assignTicket = useAppStore((state) => state.assignTicket);
  const itTeamMembers = useAppStore((state) => state.itTeamMembers);
  const updateTicketMode = useAppStore((state) => state.updateTicketMode);
  const updateTicketDescription = useAppStore((state) => state.updateTicketDescription);
  const requestValidation = useAppStore((state) => state.requestValidation);
  const reopenTicket = useAppStore((state) => state.reopenTicket);
  const copyTicketShareLink = useAppStore((state) => state.copyTicketShareLink);
  const setActiveWorkbenchTicketId = useAppStore((state) => state.setActiveWorkbenchTicketId);
  const setActiveView = useAppStore((state) => state.setActiveView);
  const addToast = useAppStore((state) => state.addToast);

  const ticket = tickets.find((t) => t.id === selectedTicketId) ?? inspectedTicket;
  const [notesDraft, setNotesDraft] = useState('');
  const [drawerTab, setDrawerTab] = useState<'CHAT' | 'JOB_LOG' | 'HISTORY'>('JOB_LOG');
  const [, setIsSavingNotes] = useState(false);
  const [hasUnsavedEdits, setHasUnsavedEdits] = useState(false);
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);

  const requestGuardedAction = useCallback(
    (action: () => void) => {
      if (hasUnsavedEdits) {
        setPendingAction(() => action);
      } else {
        action();
      }
    },
    [hasUnsavedEdits]
  );

  const closeDrawer = useCallback(() => {
    requestGuardedAction(() => {
      setHasUnsavedEdits(false);
      setPendingAction(null);
      setSelectedTicketId(null);
    });
  }, [requestGuardedAction, setSelectedTicketId]);

  const drawerRef = useRef<HTMLDivElement>(null);
  const triggerElementRef = useRef<HTMLElement | null>(null);

  // Focus capture and restoration lifecycle
  useEffect(() => {
    if (!selectedTicketId) return;
    if (!triggerElementRef.current) {
      triggerElementRef.current = document.activeElement as HTMLElement | null;
    }

    return () => {
      if (triggerElementRef.current && document.body.contains(triggerElementRef.current)) {
        triggerElementRef.current.focus();
      }
      triggerElementRef.current = null;
    };
  }, [selectedTicketId]);

  // Transfer focus appropriately whenever drawer state changes (loading -> loaded, or error)
  useEffect(() => {
    if (!selectedTicketId) return;
    const transferFocus = () => {
      const container = drawerRef.current;
      if (!container) return;
      const focusable = container.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      if (focusable.length > 0) {
        focusable[0].focus();
      } else {
        container.focus();
      }
    };
    transferFocus();
  }, [selectedTicketId, isInspectingTicket, Boolean(ticket), Boolean(inspectTicketError)]);

  // Keyboard Escape listener (capture phase: drawer handles first as topmost overlay)
  useEffect(() => {
    if (!selectedTicketId) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeDrawer();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [selectedTicketId, closeDrawer]);

  // Focus containment (Tab trap inside topmost drawer)
  const handleDrawerKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Tab' && drawerRef.current) {
      const focusable = drawerRef.current.querySelectorAll<HTMLElement>(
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
  }, []);

  useEffect(() => {
    if (!ticket) return;
    fetchTicketCommentsApi(ticket.id);
  }, [ticket?.id, fetchTicketCommentsApi]);

  useEffect(() => {
    if (ticket) {
      setNotesDraft(ticket.technicianDiagnosis || ticket.description);
      
    }
  }, [ticket?.id]);

  // @spec F-C3: Refresh ticket status after server auto-closure deadline elapses
  useEffect(() => {
    if (!ticket || ticket.status !== 'RESL' || !ticket.closureDeadlineAt) return;
    const deadlineMs = new Date(ticket.closureDeadlineAt).getTime();
    if (Number.isNaN(deadlineMs)) return;
    const delayMs = Math.max(0, deadlineMs - Date.now() + 1000);
    if (delayMs > 3600000) return;
    const timer = window.setTimeout(() => {
      const state = useAppStore.getState();
      if (state.fetchQueueApi) {
        state.fetchQueueApi();
      }
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [ticket?.id, ticket?.status, ticket?.closureDeadlineAt]);

  if (!selectedTicketId) return null;

  if (isInspectingTicket && !ticket) {
    return (
      <div className="fixed inset-0 z-[70] flex justify-end bg-black/30 backdrop-blur-[1px] transition-opacity">
        <div
          className="fixed inset-0"
          onClick={() => setSelectedTicketId(null)}
          aria-hidden="true"
        />
        <aside
          ref={drawerRef}
          tabIndex={-1}
          onKeyDown={handleDrawerKeyDown}
          aria-label="Loading Ticket Drawer"
          className="relative z-10 w-full max-w-xl bg-surface h-full shadow-2xl border-l border-line flex flex-col items-center justify-center p-8 space-y-3 focus:outline-none"
        >
          <Clock className="w-8 h-8 animate-spin text-orange-500" />
          <p className="text-sm font-bold text-ink">Loading Ticket Record...</p>
          <p className="text-xs text-zinc-500">Fetching canonical log from server</p>
          <button
            type="button"
            onClick={() => setSelectedTicketId(null)}
            className="mt-4 px-3.5 py-1.5 rounded-xl border border-line text-xs font-semibold text-zinc-600 hover:text-ink hover:bg-zinc-100 transition-colors"
          >
            Cancel Loading
          </button>
        </aside>
      </div>
    );
  }

  if (inspectTicketError && !ticket) {
    return (
      <div className="fixed inset-0 z-[70] flex justify-end bg-black/30 backdrop-blur-[1px] transition-opacity">
        <div
          className="fixed inset-0"
          onClick={() => setSelectedTicketId(null)}
          aria-hidden="true"
        />
        <aside
          ref={drawerRef}
          tabIndex={-1}
          onKeyDown={handleDrawerKeyDown}
          aria-label="Error Loading Ticket Drawer"
          className="relative z-10 w-full max-w-xl bg-surface h-full shadow-2xl border-l border-line flex flex-col items-center justify-center p-8 space-y-3 text-center focus:outline-none"
        >
          <p className="text-sm font-bold text-rose-600">Failed to Load Ticket Record</p>
          <p className="text-xs text-zinc-500 max-w-sm">{inspectTicketError}</p>
          <button
            type="button"
            onClick={() => setSelectedTicketId(null)}
            className="px-4 py-2 bg-zinc-800 text-white rounded-xl text-xs font-bold"
          >
            Close
          </button>
        </aside>
      </div>
    );
  }

  if (!ticket) return null;

  const messages = ticket.messages ?? [];
  const techSenderName = ticket.workedBy ?? currentUser?.name ?? 'Christian (IT Specialist)';
  const isAdmin = currentUser?.role === 'admin' || currentUser?.role === 'supervisor';
  const isOwner = canEditTicket(currentUser, ticket);
  const canMutateTicket = isOwner || isAdmin;

  const deadlineDate = ticket.closureDeadlineAt ? new Date(ticket.closureDeadlineAt) : null;
  const isDeadlineValid = Boolean(deadlineDate && !Number.isNaN(deadlineDate.getTime()));
  const isDeadlinePast = isDeadlineValid && deadlineDate!.getTime() <= Date.now();

  const handleOpenWorkbench = () => {
    // Preserve explicit claiming: opening a ticket or workbench must not claim it automatically
    setActiveWorkbenchTicketId(ticket.id);
    setSelectedTicketId(null);
    setActiveView('workbench');
    addToast('Opened in Workbench', `Switched to ${ticket.ticketCode} workbench`, 'success');
  };

  const handleSaveJobLog = async () => {
    if (!canMutateTicket) {
      addToast('Permission Denied', `Ticket is assigned to ${ticket.workedBy || 'another technician'}`, 'warning');
      return;
    }
    setIsSavingNotes(true);
    try {
      await ticketsApi.updateServiceRecord(ticket.id, {
        diagnosis: notesDraft,
      });
      updateTicketDescription(ticket.id, notesDraft);
      addToast('Service Record Saved', 'Diagnosis & resolution saved to database', 'success');
    } catch (err) {
      addToast('Save Failed', err instanceof Error ? err.message : 'Failed to save service record', 'warning');
    } finally {
      setIsSavingNotes(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex justify-end bg-black/30 backdrop-blur-[1px] animate-fade-in">
      <div
        className="fixed inset-0"
        onClick={closeDrawer}
        aria-hidden="true"
      />
      <aside
        ref={drawerRef}
        onKeyDown={handleDrawerKeyDown}
        className="relative z-10 w-full max-w-xl bg-surface h-full shadow-2xl border-l border-line flex flex-col justify-between overflow-hidden animate-drawer-in"
      >
        {/* Drawer Header */}
        <JobLogDrawerHeader
          ticket={ticket}
          drawerTab={drawerTab}
          messageCount={messages.length}
          onSelectTab={(tab) => requestGuardedAction(() => setDrawerTab(tab))}
          onCopyShareLink={() => copyTicketShareLink(ticket.ticketCode, ticket.id)}
          onRequestValidation={() => requestValidation(ticket.id)}
          onClose={closeDrawer}
        />

        {pendingAction && (
          <div
            role="alert"
            className="mx-3.5 sm:mx-5 mt-3 p-3 rounded-xl bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-2 text-xs"
          >
            <span className="font-semibold text-amber-900">
              You have unsaved ticket edits. Discard changes?
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPendingAction(null)}
                className="px-2.5 py-1 rounded-lg bg-white border border-line text-ink font-semibold"
              >
                Keep Editing
              </button>
              <button
                type="button"
                onClick={() => {
                  const act = pendingAction;
                  setHasUnsavedEdits(false);
                  setPendingAction(null);
                  act();
                }}
                className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-semibold"
              >
                Discard Changes
              </button>
            </div>
          </div>
        )}

        {/* Drawer Body */}
        <div className="p-3.5 sm:p-5 pb-4 overflow-y-auto flex-1 space-y-3.5">
          {/* Compact Requester Approval Banner (When status is RESL) */}
          {ticket.status === 'RESL' && (
            <div className="bg-amber-50/90 border border-amber-200 rounded-2xl p-3.5 space-y-2.5 animate-fade-in">
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 border border-amber-300 text-xs font-bold">
                  <Clock className="w-3.5 h-3.5 text-amber-600 animate-pulse" />
                  <span>Waiting for requester approval</span>
                </div>
                <span className="text-[11px] font-medium text-amber-700">
                  Awaiting {ticket.requestor} sign-off
                </span>
              </div>
              <p className="text-xs text-zinc-600 leading-relaxed">
                Technician <strong>{ticket.workedBy}</strong> marked this repair resolved. Requester validation is pending.
              </p>
              <div
                data-testid="closure-deadline-banner"
                className="text-[11px] font-medium text-amber-800 dark:text-amber-200 bg-amber-100/70 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/30 rounded-xl px-3 py-1.5"
              >
                {isDeadlineValid ? (
                  isDeadlinePast ? (
                    <span>Auto-close deadline passed ({deadlineDate!.toLocaleString()}). Refreshing status from server…</span>
                  ) : (
                    <span>Auto-closes if unconfirmed at: <strong className="font-mono">{deadlineDate!.toLocaleString()}</strong></span>
                  )
                ) : (
                  <span>Legacy verification policy (no automatic closure deadline).</span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={async () => {
                    if (ticket.closureUrl) {
                      if (navigator.clipboard?.writeText) {
                        await navigator.clipboard.writeText(ticket.closureUrl);
                      }
                      addToast(
                        'Viber Link Copied',
                        `Viber resolution link copied to clipboard`,
                        'success'
                      );
                    } else {
                      await copyTicketShareLink(ticket.ticketCode, ticket.id, { mode: 'validation' });
                    }
                  }}
                  className="py-1.5 px-3 bg-white dark:bg-surface hover:bg-amber-50 dark:hover:bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-500/30 text-xs font-semibold rounded-xl flex items-center justify-center gap-1.5 transition-colors press-fx shadow-2xs"
                  title="Copy Viber closure link"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Viber Link</span>
                </button>
                {canMutateTicket && (
                  <button
                    type="button"
                    onClick={() => reopenTicket(ticket.id)}
                    className="py-1.5 px-3 bg-white dark:bg-surface hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border border-zinc-300 dark:border-line text-xs font-semibold rounded-xl flex items-center justify-center gap-1.5 transition-colors press-fx shadow-2xs"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reopen Ticket</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Closure Outcome Banner (When status is CLSD) */}
          {ticket.status === 'CLSD' && (
            <div
              data-testid="closure-outcome-banner"
              className={`border rounded-2xl p-3.5 space-y-1.5 animate-fade-in ${
                ticket.closureReason === 'auto_closed' || (Boolean(ticket.autoClosedAt) && !ticket.userConfirmedAt)
                  ? 'bg-zinc-50 border-zinc-200 dark:bg-zinc-800/40 dark:border-zinc-700/60'
                  : 'bg-emerald-50/80 border-emerald-200 dark:bg-emerald-500/10 dark:border-emerald-500/25'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold ${
                    ticket.closureReason === 'auto_closed' || (Boolean(ticket.autoClosedAt) && !ticket.userConfirmedAt)
                      ? 'bg-zinc-200 text-zinc-800 dark:bg-zinc-700/60 dark:text-zinc-200'
                      : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                  }`}
                >
                  {ticket.closureReason === 'auto_closed' || (Boolean(ticket.autoClosedAt) && !ticket.userConfirmedAt)
                    ? 'Auto-Closed (Deadline Elapsed)'
                    : ticket.closureReason === 'delegate_confirmed' || Boolean(ticket.confirmedViaDelegationId)
                    ? 'Closed via Delegate Confirmation'
                    : ticket.closureReason === 'admin_override'
                    ? 'Closed via Admin Override'
                    : ticket.userConfirmedAt || ticket.closureReason === 'requester_confirmed'
                    ? 'Confirmed by Requester'
                    : 'Closed (Legacy Record)'}
                </span>
                {ticket.autoClosedAt && (ticket.closureReason === 'auto_closed' || !ticket.userConfirmedAt) ? (
                  <span className="text-[11px] font-mono text-zinc-500">
                    Auto-closed: {new Date(ticket.autoClosedAt).toLocaleString()}
                  </span>
                ) : ticket.userConfirmedAt ? (
                  <span className="text-[11px] font-mono text-emerald-700 dark:text-emerald-300">
                    Confirmed: {new Date(ticket.userConfirmedAt).toLocaleString()}
                  </span>
                ) : null}
              </div>
              {ticket.confirmedBy && (
                <p className="text-[11px] text-zinc-600">
                  Confirmed by: <strong>{ticket.confirmedBy}</strong>
                </p>
              )}
            </div>
          )}

          {/* TAB 1: TWO-WAY LIVE CHAT WITH EMPLOYEE */}
          {drawerTab === 'CHAT' ? (
            <JobLogDrawerChat
              ticket={ticket}
              techSenderName={techSenderName}
              readOnly={false}
              onSendMessage={(msg, isInternal) => {
                if (!canMutateTicket) {
                  addToast(
                    'Permission Denied',
                    `Ticket is assigned to ${ticket.workedBy || 'another technician'}. Only the assigned owner, supervisor, or admin may post comments.`,
                    'warning'
                  );
                  return false;
                }
                return sendTicketMessageApi(ticket.id, msg, isInternal);
              }}
            />
          ) : drawerTab === 'HISTORY' ? (
            <JobLogDrawerTimeline ticketId={ticket.id} />
          ) : (
            /* TAB 2: 15-COLUMN JOB LOG & WORK CONTROLS */
            <div className="space-y-4">
              <JobLogDrawerRecordForm
                ticket={ticket}
                isAdmin={isAdmin}
                itTeamMembers={itTeamMembers}
                onAssignTicket={assignTicket}
                onSaveJobLog={handleSaveJobLog}
                onUpdateMode={(mode) => updateTicketMode(ticket.id, mode)}
                onDirtyChange={setHasUnsavedEdits}
              />
              <ReassignRequesterPanel
                ticket={ticket}
                canReassign={
                  ticket.status === 'CLSD'
                    ? currentUser?.role === 'supervisor' || currentUser?.role === 'admin'
                    : currentUser?.role === 'it' ||
                      currentUser?.role === 'supervisor' ||
                      currentUser?.role === 'admin'
                }
              />
              <TicketDelegationsPanel
                ticketId={ticket.id}
                canManage={
                  currentUser?.role === 'it' ||
                  currentUser?.role === 'supervisor' ||
                  currentUser?.role === 'admin'
                }
                compact
              />
            </div>
          )}
        </div>

        {/* Drawer Footer Controls */}
        <div className="p-3 sm:p-4 border-t border-line bg-canvas/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 shrink-0">
          <div className="flex items-center gap-2 text-xs text-ink-subtle">
            <Clock className="w-3.5 h-3.5 text-ink-faint" />
            <span>Priority:</span>
            <span className="font-semibold text-ink">{ticket.priority}</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleOpenWorkbench}
              className="flex-1 sm:flex-initial px-3 py-2 bg-orange-500 hover:bg-orange-600 active:scale-95 text-white text-xs font-bold rounded-xl inline-flex items-center justify-center gap-1.5 transition-all shadow-sm whitespace-nowrap"
            >
              <Wrench className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Go to Active Workbench</span>
              <span className="sm:hidden">Workbench</span>
            </button>
            {ticket.status === 'OPEN' && (
              <button
                type="button"
                onClick={() => claimTicketApi(ticket.id)}
                className="flex-1 sm:flex-initial px-3.5 py-2 bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold rounded-xl flex items-center justify-center gap-1.5 transition-colors press-fx whitespace-nowrap"
              >
                <UserCheck className="w-3.5 h-3.5 text-emerald-400" />
                <span>Claim Ticket</span>
              </button>
            )}
            {ticket.status === 'PROG' && (
              canMutateTicket ? (
                <button
                  type="button"
                  onClick={async () => {
                    await updateTicketStatusApi(ticket.id, 'RESL', ticket.mode || 'SITE');
                  }}
                  className="flex-1 sm:flex-initial px-3.5 py-2 bg-brand hover:bg-brand-hover text-white text-xs font-semibold rounded-xl flex items-center justify-center gap-1.5 transition-colors press-fx whitespace-nowrap"
                >
                  <Wrench className="w-3.5 h-3.5" />
                  <span>Mark as Resolved</span>
                </button>
              ) : (
                <span className="px-2.5 py-1.5 rounded-xl bg-zinc-100 text-zinc-600 text-xs font-medium border border-zinc-200 truncate">
                  Assigned to {ticket.workedBy || 'another technician'}
                </span>
              )
            )}
            <button
              type="button"
              onClick={closeDrawer}
              className="px-3 py-2 bg-surface hover:bg-zinc-100 text-ink-subtle border border-line text-xs font-medium rounded-xl transition-colors press-fx shrink-0"
            >
              Close
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
};
