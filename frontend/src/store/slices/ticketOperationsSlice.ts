import type { AppSliceCreator } from '../types';
import type {
  Ticket,
  TicketStatus,
  SupportMode,
  TaskCategoryCode,
  TicketChatMessage,
} from '../../types/ticket';
import { ticketsApi, extractApiErrorMessage } from '../../api/client';
import { mapStaffTicket } from '../../utils/mapStaffTicket';
import { sortTicketsSprint5 } from './ticketQueueSlice';
import { canEditTicket, canMutateTicket } from '../../utils/ticketPermissions';
export { canEditTicket, canMutateTicket };

export interface TicketOperationsSlice {
  // Staff Quick Intake modal & mutation
  isQuickIntakeOpen: boolean;
  setQuickIntakeOpen: (open: boolean) => void;
  quickIntakeApi: (input: {
    employeeId?: string;
    requesterId?: string;
    reporterEmployeeId?: string;
    locationId?: string;
    departmentId?: string;
    siteLocation?: string;
    taskCode: TaskCategoryCode;
    description: string;
    mode: SupportMode;
  }) => Promise<Ticket | null>;

  claimTicketApi: (ticketId: string) => Promise<boolean>;
  updateTicketStatusApi: (
    ticketId: string,
    status: TicketStatus,
    mode?: SupportMode,
    taskCode?: string
  ) => Promise<boolean>;
  pauseTicketWorkApi: (ticketId: string, reason?: string) => Promise<boolean>;
  resumeTicketWorkApi: (ticketId: string) => Promise<boolean>;
  startRepairApi: (ticketId: string) => Promise<boolean>;
  fetchTicketCommentsApi: (ticketId: string) => Promise<void>;
  sendTicketMessageApi: (
    ticketId: string,
    message: string,
    isInternal?: boolean
  ) => Promise<boolean>;

  updateTicketMode: (ticketId: string, mode: SupportMode) => void;
  updateTicketTask: (ticketId: string, taskCode: TaskCategoryCode) => void;
  updateTicketDescription: (ticketId: string, description: string) => void;
  resolveTicket: (ticketId: string) => Promise<void>;
  requestValidation: (ticketId: string) => Promise<boolean>;
  confirmClosure: (ticketId: string) => Promise<void>;
  reopenTicket: (ticketId: string, reason?: string) => Promise<void>;
  assignTicket: (
    ticketId: string,
    technicianName: string,
    technicianId: string
  ) => Promise<boolean>;
}

const formatTimeAmPm = (date: Date) =>
  date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

const updateTicketInState = (
  state: any,
  ticketId: string,
  updater: (t: Ticket) => Ticket
) => ({
  tickets: state.tickets.map((t: Ticket) => (t.id === ticketId ? updater(t) : t)),
  inspectedTicket:
    state.inspectedTicket?.id === ticketId
      ? updater(state.inspectedTicket)
      : state.inspectedTicket,
  workbenchTicket:
    state.workbenchTicket?.id === ticketId
      ? updater(state.workbenchTicket)
      : state.workbenchTicket,
});

const findTargetTicket = (state: any, ticketId: string): Ticket | undefined =>
  state.tickets.find((t: Ticket) => t.id === ticketId) ??
  (state.inspectedTicket?.id === ticketId ? state.inspectedTicket : undefined) ??
  (state.workbenchTicket?.id === ticketId ? state.workbenchTicket : undefined);

export const createTicketOperationsSlice: AppSliceCreator<TicketOperationsSlice> = (set, get) => ({
  isQuickIntakeOpen: false,
  setQuickIntakeOpen: (open) => set({ isQuickIntakeOpen: open }),

  quickIntakeApi: async (input) => {
    try {
      const res = await ticketsApi.quickIntake({
        employee_id: input.employeeId || undefined,
        requester_id: input.requesterId || undefined,
        reporter_employee_id: input.reporterEmployeeId || undefined,
        ...(input.locationId ? { location_id: input.locationId } : {}),
        ...(input.departmentId ? { department_id: input.departmentId } : {}),
        ...(input.siteLocation?.trim() ? { site_location: input.siteLocation.trim() } : {}),
        task_code: input.taskCode,
        description: input.description,
        mode: input.mode,
      });

      const newTicket: Ticket = {
        ...mapStaffTicket(res, get().serverDictionaries),
        employeeId: input.employeeId || res.employee_id_number || undefined,
        intakeSource: 'Walk-in / Viber',
      };

      set((state) => ({
        tickets: sortTicketsSprint5([newTicket, ...state.tickets.filter((ticket) => ticket.id !== newTicket.id)]),
      }));

      get().addToast(
        `Ticket ${newTicket.ticketCode} Created!`,
        'Saved to the support queue.',
        'success'
      );
      get().invalidateHubSummaries();

      return newTicket;
    } catch (err: unknown) {
      const msg = extractApiErrorMessage(err, 'Failed to submit quick intake ticket to server');
      get().addToast('Quick Intake Error', msg, 'warning');
      return null;
    }
  },

  claimTicketApi: async (ticketId: string) => {
    const sessionAtStart = get().authSessionId;
    const sessionUser = get().currentUser;
    if (!sessionUser) return false;

    const target = findTargetTicket(get(), ticketId);
    if (!target) return false;

    try {
      const res = await ticketsApi.claimTicket(ticketId);
      // Invalidate if session changed or logged out while request was in-flight
      if (get().authSessionId !== sessionAtStart || !get().currentUser) return false;

      const techName = res?.technician_name || sessionUser.name;
      const techId = res?.assigned_tech_id || sessionUser.id;

      const mapped = res ? mapStaffTicket(res, get().serverDictionaries, techName) : null;
      set((state) =>
        updateTicketInState(state, ticketId, (t) => ({
          ...t,
          ...(mapped || {}),
          status: 'PROG',
          workedBy: techName,
          workedById: techId,
          assigned_tech_id: techId,
          messages: t.messages,
        }))
      );

      get().addToast(
        `Claimed ${target.ticketCode || 'Ticket'}`,
        `Assigned to ${techName} • In Progress`,
        'success'
      );

      try {
        const queueRefreshed = await get().fetchQueueApi();
        if (queueRefreshed === false) {
          get().addToast(
            'Stale Preview',
            'Ticket was claimed successfully, but background queue sync timed out.',
            'warning'
          );
        }
        get().invalidateHubSummaries();
      } catch {
        get().addToast(
          'Stale Preview',
          'Ticket was claimed successfully, but background queue sync timed out.',
          'warning'
        );
      }
      return true;
    } catch (err: unknown) {
      if (get().authSessionId !== sessionAtStart || !get().currentUser) return false;
      const msg = extractApiErrorMessage(err, 'Ticket could not be claimed (already assigned)');
      get().addToast('Claim Conflict', msg, 'warning');
      return false;
    }
  },

  updateTicketStatusApi: async (ticketId: string, status: TicketStatus, mode?: SupportMode, taskCode?: string) => {
    const sessionAtStart = get().authSessionId;
    const sessionUser = get().currentUser;
    if (!sessionUser) return false;

    const target = findTargetTicket(get(), ticketId);
    if (!target) return false;

    if (target.status !== 'OPEN' && (target.assigned_tech_id || target.workedById) && !canMutateTicket(sessionUser, target)) {
      get().addToast('Permission Denied', `Ticket is assigned to ${target.workedBy || 'another technician'}. Only the assigned owner or
      supervisor/admin may update status.`, 'warning');
      return false;
    }

    if (target.status === 'CLSD' && status === 'PROG') {
      await get().reopenTicket(ticketId, 'Reopened from staff workspace');
      return true;
    }

    const prevStatus = target.status;
    const prevMode = target.mode;

    // Narrow optimistic update for this ticket only
    set((state) =>
      updateTicketInState(state, ticketId, (t) => ({
        ...t,
        status,
        mode: mode || t.mode,
        taskCode: (taskCode as TaskCategoryCode) || t.taskCode,
      }))
    );

    try {
      const res = await ticketsApi.updateStatus(ticketId, {
        status: status as any,
        mode: mode || (target.mode as any),
        task_code: taskCode || (target.taskCode as any),
      });

      if (get().authSessionId !== sessionAtStart || !get().currentUser) return false;

      get().addToast('Status Updated', `${target.ticketCode} is now ${status}`, 'info');

      // Development / Test: Backend returns closure_url when transitioning to RESL
      const closureUrl = (res as any)?.closure_url;
      if (closureUrl) {
        set((state) =>
          updateTicketInState(state, ticketId, (t) => ({
            ...t,
            closureUrl,
          }))
        );
        let copied = false;
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(closureUrl);
            copied = true;
          }
        } catch {
          // Fallback if clipboard API restricted
        }
        if (copied) {
          get().addToast(
            'Viber Closure Link Copied!',
            `Direct resolution link copied: ${closureUrl}`,
            'success'
          );
        } else {
          get().addToast(
            'Verification Link Generated',
            `Share link with employee: ${closureUrl}`,
            'info'
          );
        }
      } else if (status === 'RESL') {
        const notifyStatus = res?.notification_status;
        if (notifyStatus === 'skipped_no_email') {
          get().addToast(
            'Resolved (No Email)',
            'Requester has no registered email; ticket will auto-close in 1 hour unless confirmed by delegate.',
            'info'
          );
        } else if (notifyStatus === 'delivery_failed') {
          get().addToast(
            'Resolved (Email Failed)',
            'Ticket resolved, but verification email failed to send. Retry via Reissue Verification Link if needed.',
            'warning'
          );
        } else {
          get().addToast(
            'Verification Email Sent',
            'A secure closure verification email has been delivered to the employee.',
            'info'
          );
        }
      }

      try {
        const queueRefreshed = await get().fetchQueueApi();
        if (queueRefreshed === false) {
          get().addToast(
            'Stale Preview',
            'Ticket was claimed successfully, but background queue sync timed out.',
            'warning'
          );
        }
        get().invalidateHubSummaries();
      } catch {
        get().addToast(
          'Stale Preview',
          'Ticket was claimed successfully, but background queue sync timed out.',
          'warning'
        );
      }
      return true;
    } catch (err: unknown) {
      if (get().authSessionId !== sessionAtStart || !get().currentUser) return false;

      // Narrow rollback ONLY on this ticket
      set((state) =>
        updateTicketInState(state, ticketId, (t) => ({
          ...t,
          status: prevStatus,
          mode: prevMode,
        }))
      );
      const msg = extractApiErrorMessage(err, 'Failed to update ticket status');
      get().addToast('Error', msg, 'warning');
      return false;
    }
  },

  fetchTicketCommentsApi: async (ticketId: string) => {
    const sessionAtStart = get().authSessionId;
    try {
      const comments = await ticketsApi.getComments(ticketId);
      // Guard against late responses and logged-out session
      if (get().authSessionId !== sessionAtStart || !get().currentUser) return;
      if (
        get().selectedTicketId !== ticketId &&
        get().activeWorkbenchTicketId !== ticketId &&
        !get().tickets.some((t) => t.id === ticketId)
      ) {
        return;
      }

      if (Array.isArray(comments)) {
        // @spec F-07: Map canonical author_name / author_role / is_internal / created_at; employee messages must not be presented as IT replies
        const serverMessages: TicketChatMessage[] = comments.map((c) => {
          const isInternal = Boolean(c.is_internal);
          const authorRole = c.author_role || c.sender_role;
          const isEmployee = authorRole === 'employee';
          const role: 'it' | 'employee' = isInternal ? 'it' : (isEmployee ? 'employee' : 'it');
          const name = c.author_name || c.sender_name || (isInternal ? '🔒 Internal IT Note' : (isEmployee ? 'Employee' : 'IT Support'));
          return {
            id: c.id,
            senderRole: role,
            senderName: name,
            message: c.body,
            isInternal,
            timestamp: c.created_at
              ? new Date(c.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
              : '',
          };
        });

        set((state) =>
          updateTicketInState(state, ticketId, (t) => {
            const currentMsgs = t.messages ?? [];
            const serverIdSet = new Set(serverMessages.map((m) => m.id));
            // @spec F-07: Merge by server UUID; keep successful local sends until acknowledged by a server ID.
            // Do not deduplicate distinct messages solely because their text matches.
            const pendingOrLocal = currentMsgs.filter(
              (m) => m.id.startsWith('temp-msg-') && !serverIdSet.has(m.id)
            );
            return {
              ...t,
              messages: [...serverMessages, ...pendingOrLocal],
            };
          })
        );
      }
    } catch {
      // silent catch for polling
    }
  },

  sendTicketMessageApi: async (ticketId: string, message: string, isInternal = false) => {
    const trimmed = message.trim();
    if (!trimmed) return false;

    const sessionAtStart = get().authSessionId;
    const sessionUser = get().currentUser;
    if (!sessionUser) return false;

    const target = findTargetTicket(get(), ticketId);
    if (!target) return false;

    // Strict ownership: assigned tickets may only receive staff comments from the assigned owner
    if ((target.assigned_tech_id || target.workedById) && !canEditTicket(sessionUser, target)) {
      get().addToast('Permission Denied', `Ticket is assigned to ${target.workedBy || 'another technician'}. Only the assigned owner may post comments.`, 'warning');
      return false;
    }

    const currentSenderName = isInternal
      ? '🔒 Internal Note'
      : (sessionUser.name || 'IT Support');

    const tempId = 'temp-msg-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
    const optimisticMsg: TicketChatMessage = {
      id: tempId,
      senderRole: 'it',
      senderName: currentSenderName,
      message: trimmed,
      timestamp: formatTimeAmPm(new Date()),
      isInternal,
    };

    // Optimistically add message
    set((state) =>
      updateTicketInState(state, ticketId, (t) => ({
        ...t,
        messages: [...(t.messages ?? []), optimisticMsg],
      }))
    );

    try {
      const serverComment = await ticketsApi.addComment(ticketId, {
        body: trimmed,
        is_internal: isInternal,
      });

      if (get().authSessionId !== sessionAtStart || !get().currentUser) return false;

      // Reconcile with canonical server comment ID and timestamp
      const canonicalId = serverComment?.id || tempId;
      const canonicalTime = serverComment?.created_at
        ? new Date(serverComment.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        : optimisticMsg.timestamp;

      set((state) =>
        updateTicketInState(state, ticketId, (t) => ({
          ...t,
          messages: (t.messages ?? []).map((m) =>
            m.id === tempId
              ? { ...m, id: canonicalId, timestamp: canonicalTime }
              : m
          ),
        }))
      );
      return true;
    } catch (err: unknown) {
      if (get().authSessionId !== sessionAtStart || !get().currentUser) return false;

      // Failed! Remove optimistic message so it does not falsely appear delivered
      set((state) =>
        updateTicketInState(state, ticketId, (t) => ({
          ...t,
          messages: (t.messages ?? []).filter((m) => m.id !== tempId),
        }))
      );
      const msg = extractApiErrorMessage(err, 'Message failed to send to server');
      get().addToast('Chat Error', msg, 'warning');
      return false;
    }
  },

  updateTicketMode: async (ticketId, mode) => {
    const target = findTargetTicket(get(), ticketId);
    if (!target) return;
    const sessionUser = get().currentUser;
    if ((target.assigned_tech_id || target.workedById) && !canMutateTicket(sessionUser, target)) {
      get().addToast('Permission Denied', `Ticket is assigned to ${target.workedBy || 'another technician'}. Only the assigned owner or supervisor/admin may update support mode.`, 'warning');
      return;
    }
    if (target.status === 'OPEN' || target.status === 'CLSD') {
      const prevMode = target.mode;
      set((state) => updateTicketInState(state, ticketId, (t) => ({ ...t, mode })));
      try {
        await ticketsApi.updateServiceRecord(ticketId, { mode });
        get().addToast(
          'Support Mode Updated',
          `${target.ticketCode} set to ${mode === 'SITE' ? 'On-Site (SITE)' : 'Remote (REM)'}`,
          'info'
        );
        void get().fetchInspectedTicketApi?.(ticketId);
      } catch (err: unknown) {
        set((state) => updateTicketInState(state, ticketId, (t) => ({ ...t, mode: prevMode })));
        get().addToast(
          'Error',
          extractApiErrorMessage(err, 'Failed to update support mode.'),
          'warning'
        );
      }
      return;
    }
    const ok = await get().updateTicketStatusApi(ticketId, target.status, mode, target.taskCode);
    if (ok) {
      get().addToast(
        'Support Mode Updated',
        `${target.ticketCode} set to ${mode === 'SITE' ? 'On-Site (SITE)' : 'Remote (REM)'}`,
        'info'
      );
    }
  },

  updateTicketTask: (ticketId, taskCode) => {
    const target = findTargetTicket(get(), ticketId);
    if (!target) return;
    const sessionUser = get().currentUser;
    if ((target.assigned_tech_id || target.workedById) && !canMutateTicket(sessionUser, target)) {
      get().addToast('Permission Denied', `Ticket is assigned to ${target.workedBy || 'another technician'}. Only the assigned owner or supervisor/admin may update the diagnosed task.`, 'warning');
      return;
    }
    const prevTaskCode = target.taskCode;
    const prevTask = target.task;
    const catName =
      get().serverDictionaries?.tasks?.find((c) => c.code === taskCode)?.name ?? target.task;
    set((state) =>
      updateTicketInState(state, ticketId, (t) => ({
        ...t,
        taskCode,
        task: catName,
      }))
    );
    if (target.status === 'OPEN' || target.status === 'CLSD') {
      void (async () => {
        try {
          await ticketsApi.updateServiceRecord(ticketId, { task_code: taskCode });
          get().addToast(
            'Diagnosed Task Updated',
            `Reclassified to ${catName} (${taskCode})`,
            'success'
          );
          void get().fetchInspectedTicketApi?.(ticketId);
        } catch (err: unknown) {
          set((state) =>
            updateTicketInState(state, ticketId, (t) => ({
              ...t,
              taskCode: prevTaskCode,
              task: prevTask,
            }))
          );
          get().addToast(
            'Error',
            extractApiErrorMessage(err, 'Failed to update diagnosed task.'),
            'warning'
          );
        }
      })();
      return;
    }
    get().addToast(
      'Diagnosed Task Updated',
      `Reclassified to ${catName} (${taskCode})`,
      'success'
    );
    get().updateTicketStatusApi(ticketId, target.status, target.mode, taskCode);
  },

  updateTicketDescription: async (ticketId, description) => {
    const target = findTargetTicket(get(), ticketId);
    const sessionUser = get().currentUser;
    if (target && (target.assigned_tech_id || target.workedById) && !canMutateTicket(sessionUser, target)) {
      get().addToast('Permission Denied', `Ticket is assigned to ${target.workedBy || 'another technician'}. Only the assigned owner or supervisor/admin may update notes.`, 'warning');
      return;
    }
    const prevDescription = target?.description;
    const prevDiagnosis = target?.technicianDiagnosis;
    set((state) =>
      updateTicketInState(state, ticketId, (t) => ({
        ...t,
        description,
        technicianDiagnosis: description,
      }))
    );
    if (target && !target.id.startsWith('t-') && !target.id.startsWith('tracked-')) {
      try {
        await ticketsApi.updateServiceRecord(ticketId, { diagnosis: description });
      } catch (err: unknown) {
        set((state) =>
          updateTicketInState(state, ticketId, (t) => ({
            ...t,
            description: prevDescription ?? t.description,
            technicianDiagnosis: prevDiagnosis,
          }))
        );
        get().addToast('Save Failed', extractApiErrorMessage(err, 'Failed to save job log notes'), 'warning');
        return;
      }
    }
    get().addToast(
      'Job Log Notes Saved',
      'Technical symptoms & repair summary updated',
      'success'
    );
  },

  resolveTicket: async (ticketId) => {
    const target = findTargetTicket(get(), ticketId);
    if (!target) return;
    const sessionUser = get().currentUser;
    if ((target.assigned_tech_id || target.workedById) && !canMutateTicket(sessionUser, target)) {
      get().addToast('Permission Denied', `Ticket is assigned to ${target.workedBy || 'another technician'}. Only the assigned owner or supervisor/admin may resolve.`, 'warning');
      return;
    }
    const mode = target.mode || 'SITE';
    const taskCode = target.taskCode;
    await get().updateTicketStatusApi(ticketId, 'RESL', mode, taskCode);
  },

  pauseTicketWorkApi: async (ticketId, reason) => {
    const target = findTargetTicket(get(), ticketId);
    if (!target) return false;
    const sessionUser = get().currentUser;
    if (!canMutateTicket(sessionUser, target)) {
      get().addToast('Permission Denied', `Only the assigned technician or supervisor/admin may pause work on ${target.ticketCode}.`, 'warning');
      return false;
    }
    if (target.status !== 'PROG' || target.isPaused) {
      return false;
    }
    try {
      const updated = await ticketsApi.pauseTicketWork(ticketId, reason);
      const mapped = mapStaffTicket(updated, get().serverDictionaries, target.workedBy);
      set((state) =>
        updateTicketInState(state, ticketId, (t) => ({
          ...t,
          ...mapped,
          isPaused: mapped.isPaused ?? true,
          messages: t.messages,
        }))
      );
      get().addToast('Work Paused', `${target.ticketCode} labor timer paused on server.`, 'info');
      return true;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to pause work on server';
      get().addToast('Pause Failed', msg, 'warning');
      return false;
    }
  },

  resumeTicketWorkApi: async (ticketId) => {
    const target = findTargetTicket(get(), ticketId);
    if (!target) return false;
    const sessionUser = get().currentUser;
    if (!canMutateTicket(sessionUser, target)) {
      get().addToast('Permission Denied', `Only the assigned technician or supervisor/admin may resume work on ${target.ticketCode}.`, 'warning');
      return false;
    }
    if (target.status !== 'PROG' || !target.isPaused) {
      return false;
    }
    try {
      const updated = await ticketsApi.resumeTicketWork(ticketId);
      const mapped = mapStaffTicket(updated, get().serverDictionaries, target.workedBy);
      set((state) =>
        updateTicketInState(state, ticketId, (t) => ({
          ...t,
          ...mapped,
          isPaused: mapped.isPaused ?? false,
          messages: t.messages,
        }))
      );
      get().addToast('Work Resumed', `${target.ticketCode} labor timer resumed.`, 'success');
      return true;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to resume work on server';
      get().addToast('Resume Failed', msg, 'warning');
      return false;
    }
  },

  startRepairApi: async (ticketId) => {
    const target = findTargetTicket(get(), ticketId);
    if (!target) return false;
    const sessionUser = get().currentUser;
    if (!canMutateTicket(sessionUser, target)) {
      get().addToast('Permission Denied', `Only the assigned technician or supervisor/admin may start repair on ${target.ticketCode}.`, 'warning');
      return false;
    }
    if (target.status !== 'PROG') {
      return false;
    }
    try {
      const updated = await ticketsApi.startRepair(ticketId);
      const mapped = mapStaffTicket(updated, get().serverDictionaries, target.workedBy);
      set((state) =>
        updateTicketInState(state, ticketId, (t) => ({
          ...t,
          ...mapped,
          messages: t.messages,
        }))
      );
      get().addToast('Repair Timer Started', `Active repair timer started for ${target.ticketCode}.`, 'success');
      return true;
    } catch (err: unknown) {
      const msg = extractApiErrorMessage(err, 'Failed to start repair timer on server');
      get().addToast('Start Repair Failed', msg, 'warning');
      return false;
    }
  },

  requestValidation: async (ticketId) => {
    const sessionAtStart = get().authSessionId;
    const target = findTargetTicket(get(), ticketId);
    const currentUser = get().currentUser;

    if (!target || target.id.startsWith('t-') || target.id.startsWith('tracked-')) {
      return false;
    }

    try {
      const reissue = await ticketsApi.reissueVerification(ticketId);
      if (get().authSessionId !== sessionAtStart || !get().currentUser) return false;

      // Persist reminder comment in PostgreSQL only when the current user owns the ticket
      // (non-owner Admin can still reissue email/token without creating phantom local chat bubbles).
      if (canEditTicket(currentUser, target)) {
        await get().sendTicketMessageApi(
          ticketId,
          '🔔 VALIDATION REMINDER: IT Support is requesting your validation. Please test your equipment and confirm closure if working properly.',
          false
        );
      }

      const nowIso = new Date().toISOString();
      set((state) =>
        updateTicketInState(state, ticketId, (t) => ({
          ...t,
          validationRequested: true,
          validationRequestedAt: nowIso,
          closureUrl: reissue?.closure_url ?? t.closureUrl,
        }))
      );

      if (reissue?.notification_status === 'skipped_no_email') {
        get().addToast(
          'Validation Refreshed (No Email)',
          'Requester has no email on file. Use Copy Link to send the validation link via Viber/Chat.',
          'info'
        );
      } else if (reissue?.notification_status === 'delivery_failed') {
        get().addToast(
          'Email Delivery Failed',
          'Email delivery failed. Use Copy Link to send the fresh validation link via Viber/Chat.',
          'warning'
        );
      } else {
        get().addToast(
          'Validation Request Sent',
          `Sent verification email to ${target.requestor}.`,
          'success'
        );
      }
      return true;
    } catch (err: unknown) {
      if (get().authSessionId !== sessionAtStart || !get().currentUser) return false;
      const msg = extractApiErrorMessage(err, 'Failed to re-send validation request.');
      get().addToast('Validation Error', msg, 'warning');
      return false;
    }
  },

  confirmClosure: async (ticketId) => {
    const target = findTargetTicket(get(), ticketId);
    if (!target) return;
    await get().updateTicketStatusApi(ticketId, 'CLSD');
  },

  reopenTicket: async (ticketId, reason = 'Reopened via verification modal') => {
    const sessionAtStart = get().authSessionId;
    const target = findTargetTicket(get(), ticketId);
    if (!target) return;
    try {
      if (!target.id.startsWith('t-') && !target.id.startsWith('tracked-')) {
        await ticketsApi.reopenTicket(ticketId, { reason }, { isPublic: false });
      }
      if (get().authSessionId !== sessionAtStart || !get().currentUser) return;
      set((state) =>
        updateTicketInState(state, ticketId, (t) => ({
          ...t,
          status: 'PROG',
          timeFinished: undefined,
          dateFinished: undefined,
        }))
      );
      get().addToast(
        `Reopened ${target.ticketCode}`,
        'Returned to IT Support active repairs.',
        'info'
      );
      try {
        const queueRefreshed = await get().fetchQueueApi();
        if (queueRefreshed === false) {
          get().addToast(
            'Stale Preview',
            'Ticket was claimed successfully, but background queue sync timed out.',
            'warning'
          );
        }
        get().invalidateHubSummaries();
      } catch {
        get().addToast(
          'Stale Preview',
          'Ticket was claimed successfully, but background queue sync timed out.',
          'warning'
        );
      }
    } catch (err: unknown) {
      if (get().authSessionId !== sessionAtStart || !get().currentUser) return;
      const msg = extractApiErrorMessage(err, 'Failed to reopen ticket');
      get().addToast('Reopen Failed', msg, 'warning');
    }
  },

  assignTicket: async (ticketId, technicianName, technicianId) => {
    const sessionAtStart = get().authSessionId;
    const target = findTargetTicket(get(), ticketId);
    if (!target) return false;

    if (target.status !== 'OPEN' || target.assigned_tech_id || target.workedById || target.workedBy) {
      get().addToast('Assignment Blocked', 'Tickets can only be assigned before they are claimed.', 'warning');
      return false;
    }

    const prevWorkedBy = target.workedBy;
    const prevWorkedById = target.workedById;
    const prevStatus = target.status;

    const assignMsg: TicketChatMessage = {
      id: 'msg-' + Date.now(),
      senderRole: 'it',
      senderName: 'Dispatch Admin',
      message: `Ticket (${target.ticketCode}) has been assigned to ${technicianName} by Administrator.`,
      timestamp: formatTimeAmPm(new Date()),
      isInternal: true,
    };

    // Narrow optimistic update for this ticket only
    set((state) =>
      updateTicketInState(state, ticketId, (t) => ({
        ...t,
        status: t.status === 'OPEN' ? 'PROG' : t.status,
        workedBy: technicianName,
        workedById: technicianId,
        assigned_tech_id: technicianId,
        messages: [...(t.messages ?? []), assignMsg],
      }))
    );

    if (!target.id.startsWith('t-') && !target.id.startsWith('tracked-')) {
      try {
        await ticketsApi.assignTicket(ticketId, technicianId);
        if (get().authSessionId !== sessionAtStart || !get().currentUser) return false;

        get().addToast(
          `Assigned ${target.ticketCode} to ${technicianName}`,
          'Dispatch assignment synchronized to database.',
          'success'
        );

        try {
          const queueRefreshed = await get().fetchQueueApi();
          if (queueRefreshed === false) {
            get().addToast(
              'Stale Preview',
              'Assigned successfully, but background ticket queue sync timed out.',
              'warning'
            );
          }
          get().invalidateHubSummaries();
        } catch {
          get().addToast(
            'Stale Preview',
            'Assigned successfully, but background ticket queue sync timed out.',
            'warning'
          );
        }
        return true;
      } catch (err: unknown) {
        if (get().authSessionId !== sessionAtStart || !get().currentUser) return false;

        // Narrow rollback for this ticket only
        set((state) =>
          updateTicketInState(state, ticketId, (t) => ({
            ...t,
            status: prevStatus,
            workedBy: prevWorkedBy,
            workedById: prevWorkedById,
            assigned_tech_id: prevWorkedById,
            messages: (t.messages ?? []).filter((m) => m.id !== assignMsg.id),
          }))
        );
        const msg = extractApiErrorMessage(err, 'Failed to assign technician on server');
        get().addToast('Assignment Failed', msg, 'warning');
        return false;
      }
    } else {
      get().addToast(
        `Assigned ${target.ticketCode} to ${technicianName}`,
        'Local mock ticket updated.',
        'success'
      );
      return true;
    }
  },
});
