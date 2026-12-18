import type { AppSliceCreator } from '../types';
import { calendarApi, extractApiErrorMessage } from '../../api/client';
import type {
  BranchScheduleCreateInput,
  BranchScheduleStatus,
  CalendarResponse,
  RescheduleRequestItem,
  RescheduleStatus,
} from '../../types/calendar';

export interface CalendarSlice {
  calendarData: CalendarResponse | null;
  rescheduleRequests: RescheduleRequestItem[];
  isLoadingCalendar: boolean;
  calendarError: string | null;
  includeUndatedCalendar: boolean;
  setIncludeUndatedCalendar: (include: boolean) => void;

  fetchCalendarApi: (
    dateFrom: string,
    dateTo: string,
    includeUndated?: boolean
  ) => Promise<void>;
  fetchRescheduleRequestsApi: (status?: RescheduleStatus) => Promise<void>;
  rescheduleAssignmentApi: (
    ticketId: string,
    payload: { proposed_date: string; reason?: string | null },
    refreshRange?: { dateFrom: string; dateTo: string; includeUndated?: boolean }
  ) => Promise<boolean>;
  decideRescheduleRequestApi: (
    requestId: string,
    payload: { decision: 'approve' | 'reject'; note?: string | null },
    refreshRange?: { dateFrom: string; dateTo: string; includeUndated?: boolean }
  ) => Promise<boolean>;
  createBranchScheduleApi: (
    payload: BranchScheduleCreateInput,
    refreshRange?: { dateFrom: string; dateTo: string; includeUndated?: boolean }
  ) => Promise<boolean>;
  updateBranchScheduleApi: (
    scheduleId: string,
    payload: {
      technician_id?: string;
      location_id?: string;
      scheduled_date?: string;
      visit_type?: string;
      notes?: string | null;
      status?: BranchScheduleStatus;
    },
    refreshRange?: { dateFrom: string; dateTo: string; includeUndated?: boolean }
  ) => Promise<boolean>;
  deleteBranchScheduleApi: (
    scheduleId: string,
    refreshRange?: { dateFrom: string; dateTo: string; includeUndated?: boolean }
  ) => Promise<boolean>;
}

export const createCalendarSlice: AppSliceCreator<CalendarSlice> = (set, get) => ({
  calendarData: null,
  rescheduleRequests: [],
  isLoadingCalendar: false,
  calendarError: null,
  includeUndatedCalendar: false,

  setIncludeUndatedCalendar: (include) => set({ includeUndatedCalendar: include }),

  fetchCalendarApi: async (dateFrom, dateTo, includeUndated) => {
    const useUndated = includeUndated ?? get().includeUndatedCalendar;
    set({ isLoadingCalendar: true, calendarError: null });
    try {
      const data = await calendarApi.getCalendar({
        date_from: dateFrom,
        date_to: dateTo,
        include_undated: useUndated,
      });
      set({ calendarData: data, isLoadingCalendar: false });
    } catch (err: unknown) {
      const msg = extractApiErrorMessage(err, 'Failed to load shared calendar');
      set({ calendarError: msg, isLoadingCalendar: false });
    }
  },

  fetchRescheduleRequestsApi: async (status) => {
    try {
      const items = await calendarApi.listRescheduleRequests(status);
      set({ rescheduleRequests: items });
    } catch (err: unknown) {
      console.warn('Could not load reschedule requests:', err);
    }
  },

  rescheduleAssignmentApi: async (ticketId, payload, refreshRange) => {
    try {
      const res = await calendarApi.rescheduleAssignment(ticketId, payload);
      if (res.mode === 'applied') {
        get().addToast(
          'Visit Date Scheduled',
          `Visit date set to ${res.scheduled_date}.`,
          'success'
        );
      } else {
        get().addToast(
          'Reschedule Requested',
          `Submitted request for ${payload.proposed_date} pending Supervisor/Admin approval.`,
          'info'
        );
      }
      if (refreshRange) {
        await Promise.all([
          get().fetchCalendarApi(
            refreshRange.dateFrom,
            refreshRange.dateTo,
            refreshRange.includeUndated
          ),
          get().fetchRescheduleRequestsApi(),
        ]);
      } else {
        await get().fetchRescheduleRequestsApi();
      }
      return true;
    } catch (err: unknown) {
      const msg = extractApiErrorMessage(err, 'Failed to submit reschedule request');
      get().addToast('Reschedule Blocked', msg, 'warning');
      return false;
    }
  },

  decideRescheduleRequestApi: async (requestId, payload, refreshRange) => {
    try {
      const updated = await calendarApi.decideRescheduleRequest(requestId, payload);
      set((state) => ({
        rescheduleRequests: state.rescheduleRequests.map((r) =>
          r.id === requestId ? updated : r
        ),
      }));
      get().addToast(
        payload.decision === 'approve' ? 'Reschedule Approved' : 'Reschedule Rejected',
        payload.decision === 'approve'
          ? `${updated.ticket_code} moved to ${updated.proposed_date}.`
          : `${updated.ticket_code} remains on ${updated.original_date || 'unscheduled'}.`,
        payload.decision === 'approve' ? 'success' : 'info'
      );
      if (refreshRange) {
        await get().fetchCalendarApi(
          refreshRange.dateFrom,
          refreshRange.dateTo,
          refreshRange.includeUndated
        );
      }
      return true;
    } catch (err: unknown) {
      const status = (err as { response?: { status?: number } })?.response?.status;
      if (status === 409) {
        await get().fetchRescheduleRequestsApi();
        if (refreshRange) {
          await get().fetchCalendarApi(
            refreshRange.dateFrom,
            refreshRange.dateTo,
            refreshRange.includeUndated
          );
        }
      }
      const msg = extractApiErrorMessage(err, 'Failed to process reschedule decision');
      get().addToast('Decision Failed', msg, 'warning');
      return false;
    }
  },

  createBranchScheduleApi: async (payload, refreshRange) => {
    try {
      const created = await calendarApi.createBranchSchedule(payload);
      get().addToast(
        'Visit & Ticket Scheduled',
        created.ticket_code
          ? `${created.technician_name} scheduled at ${created.location_name || 'branch'} (${created.ticket_code}).`
          : `${created.technician_name} scheduled at ${created.location_name || 'branch'} on ${created.scheduled_date}.`,
        'success'
      );
      if (refreshRange) {
        await Promise.all([
          get().fetchCalendarApi(
            refreshRange.dateFrom,
            refreshRange.dateTo,
            refreshRange.includeUndated
          ),
          get().fetchQueueApi?.(),
        ]);
      } else {
        await get().fetchQueueApi?.();
      }
      return true;
    } catch (err: unknown) {
      const msg = extractApiErrorMessage(err, 'Failed to schedule technician visit');
      get().addToast('Schedule Failed', msg, 'warning');
      return false;
    }
  },

  updateBranchScheduleApi: async (scheduleId, payload, refreshRange) => {
    try {
      const updated = await calendarApi.updateBranchSchedule(scheduleId, payload);
      get().addToast(
        'Schedule Updated',
        `${updated.technician_name} • ${updated.scheduled_date} (${updated.status}).`,
        'success'
      );
      if (refreshRange) {
        await get().fetchCalendarApi(
          refreshRange.dateFrom,
          refreshRange.dateTo,
          refreshRange.includeUndated
        );
      }
      return true;
    } catch (err: unknown) {
      const msg = extractApiErrorMessage(err, 'Failed to update schedule');
      get().addToast('Update Failed', msg, 'warning');
      return false;
    }
  },

  deleteBranchScheduleApi: async (scheduleId, refreshRange) => {
    try {
      await calendarApi.deleteBranchSchedule(scheduleId);
      get().addToast('Schedule Removed', 'Branch visit removed from calendar.', 'info');
      if (refreshRange) {
        await get().fetchCalendarApi(
          refreshRange.dateFrom,
          refreshRange.dateTo,
          refreshRange.includeUndated
        );
      }
      return true;
    } catch (err: unknown) {
      const msg = extractApiErrorMessage(err, 'Failed to remove schedule');
      get().addToast('Delete Failed', msg, 'warning');
      return false;
    }
  },
});
