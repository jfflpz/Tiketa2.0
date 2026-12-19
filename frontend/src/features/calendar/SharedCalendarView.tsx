import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  RefreshCw,
  Check,
  X,
  AlertCircle,
  Loader2,
  CalendarClock,
  Calendar as CalendarIcon,
  Plus,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { ticketsApi, calendarApi, extractApiErrorMessage } from '../../api/client';
import { getAvailabilityMeta } from '../../utils/availability';
import { StaffAvatar } from '../../components/common/StaffAvatar';
import { getManilaDateIso, getManilaNow, toIsoDate } from '../../utils/manilaDate';
import { ScheduleVisitModal, type UnscheduledTicketOption } from './components/ScheduleVisitModal';
import {
  CalendarDetailModal,
  type UnifiedCalendarEntry,
} from './components/CalendarDetailModal';
import type {
  BranchScheduleItem,
  CalendarAssignmentItem,
  RescheduleStatus,
} from '../../types/calendar';

const WEEKDAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'] as const;
const MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

function getMonthGridBounds(year: number, monthIdx: number) {
  const firstOfMonth = new Date(year, monthIdx, 1);
  const lastOfMonth = new Date(year, monthIdx + 1, 0);

  // Monday-first grid offset (Mon=0 .. Sun=6)
  const startOffset = (firstOfMonth.getDay() + 6) % 7;
  const gridStart = new Date(year, monthIdx, 1 - startOffset);

  const endOffset = (7 - (((lastOfMonth.getDay() + 6) % 7) + 1)) % 7;
  const gridEnd = new Date(year, monthIdx + 1, endOffset);

  const days: { iso: string; dayNum: number; inMonth: boolean }[] = [];
  const cursor = new Date(gridStart);
  while (cursor <= gridEnd) {
    days.push({
      iso: toIsoDate(cursor),
      dayNum: cursor.getDate(),
      inMonth: cursor.getMonth() === monthIdx,
    });
    cursor.setDate(cursor.getDate() + 1);
  }

  return {
    days,
    dateFrom: toIsoDate(firstOfMonth),
    dateTo: toIsoDate(lastOfMonth),
  };
}

function getWeekBounds(anchorIso: string) {
  const [y, m, d] = anchorIso.split('-').map(Number);
  const anchor = new Date(y, m - 1, d);
  const offset = (anchor.getDay() + 6) % 7;
  const monday = new Date(anchor);
  monday.setDate(anchor.getDate() - offset);
  const days: { iso: string; dayNum: number; label: string }[] = [];
  for (let i = 0; i < 7; i++) {
    const dt = new Date(monday);
    dt.setDate(monday.getDate() + i);
    days.push({
      iso: toIsoDate(dt),
      dayNum: dt.getDate(),
      label: WEEKDAYS[i],
    });
  }
  return {
    days,
    dateFrom: days[0].iso,
    dateTo: days[6].iso,
  };
}

function isDoneStatus(status: string): boolean {
  return status === 'CLSD' || status === 'RESL' || status === 'completed';
}

function getEntryVisualState(entry: UnifiedCalendarEntry, todayIso: string) {
  const isDone = isDoneStatus(entry.status);
  const isVisited = Boolean(entry.assignment?.visit_completed_at);
  const isMissed = Boolean(!isDone && !isVisited && entry.scheduledDate && entry.scheduledDate < todayIso);
  return { isDone, isVisited, isMissed };
}

function getAvatarStatusDot(status: string, isMissed = false, isVisited = false): string {
  if (isMissed) return 'bg-yellow-400';
  if (isDoneStatus(status)) return 'bg-zinc-400';
  if (isVisited) return 'bg-teal-500';
  if (status === 'PROG') return 'bg-orange-500';
  return 'bg-sky-500';
}

function getAvatarRingClass(status: string, isMissed = false, isVisited = false): string {
  if (isMissed) {
    return 'ring-2 ring-yellow-400 dark:ring-yellow-400 shadow-xs';
  }
  if (isDoneStatus(status)) {
    return 'grayscale opacity-55 ring-2 ring-zinc-300 dark:ring-zinc-600 transition-all hover:grayscale-0 hover:opacity-100';
  }
  if (isVisited) {
    return 'ring-2 ring-teal-500 dark:ring-teal-400 shadow-xs';
  }
  return 'ring-2 ring-surface shadow-xs';
}

function getStatusBorderStyle(status: string, isMissed = false, isVisited = false): string {
  if (isMissed) {
    return 'bg-yellow-50/90 text-yellow-950 border-yellow-300 hover:border-yellow-500 dark:bg-yellow-950/35 dark:text-yellow-100 dark:border-yellow-700';
  }
  if (isDoneStatus(status)) {
    return 'bg-zinc-100/80 text-zinc-600 border-zinc-200 hover:border-zinc-400 opacity-75 dark:bg-zinc-900/40 dark:text-zinc-400 dark:border-zinc-700';
  }
  if (isVisited) {
    return 'bg-teal-50/85 text-teal-950 border-teal-300 hover:border-teal-500 dark:bg-teal-950/35 dark:text-teal-100 dark:border-teal-700';
  }
  if (status === 'PROG') {
    return 'bg-orange-50/80 text-orange-900 border-orange-200 hover:border-orange-400 dark:bg-orange-950/35 dark:text-orange-200 dark:border-orange-800';
  }
  return 'bg-sky-50/80 text-sky-900 border-sky-200 hover:border-sky-400 dark:bg-sky-950/35 dark:text-sky-200 dark:border-sky-800';
}

export const SharedCalendarView: React.FC = () => {
  const currentUser = useAppStore((state) => state.currentUser);
  const calendarData = useAppStore((state) => state.calendarData);
  const tickets = useAppStore((state) => state.tickets);
  const fetchQueueApi = useAppStore((state) => state.fetchQueueApi);
  const rescheduleRequests = useAppStore((state) => state.rescheduleRequests);
  const isLoadingCalendar = useAppStore((state) => state.isLoadingCalendar);
  const calendarError = useAppStore((state) => state.calendarError);
  const fetchCalendarApi = useAppStore((state) => state.fetchCalendarApi);
  const fetchRescheduleRequestsApi = useAppStore((state) => state.fetchRescheduleRequestsApi);
  const rescheduleAssignmentApi = useAppStore((state) => state.rescheduleAssignmentApi);
  const decideRescheduleRequestApi = useAppStore((state) => state.decideRescheduleRequestApi);
  const createBranchScheduleApi = useAppStore((state) => state.createBranchScheduleApi);
  const updateBranchScheduleApi = useAppStore((state) => state.updateBranchScheduleApi);
  const deleteBranchScheduleApi = useAppStore((state) => state.deleteBranchScheduleApi);
  const setSelectedTicketId = useAppStore((state) => state.setSelectedTicketId);
  const setActiveWorkbenchTicketId = useAppStore((state) => state.setActiveWorkbenchTicketId);
  const setActiveView = useAppStore((state) => state.setActiveView);
  const addToast = useAppStore((state) => state.addToast);

  const initialManila = useMemo(() => getManilaNow(), []);
  const todayIso = useMemo(() => getManilaDateIso(0), []);

  const [viewMode, setViewMode] = useState<'month' | 'week' | 'agenda'>(() =>
    typeof window !== 'undefined' && window.innerWidth < 640 ? 'agenda' : 'month'
  );
  const [cursorYear, setCursorYear] = useState<number>(() => initialManila.getFullYear());
  const [cursorMonth, setCursorMonth] = useState<number>(() => initialManila.getMonth());
  const [weekAnchorIso, setWeekAnchorIso] = useState<string>(() => todayIso);
  const [hubFilter, setHubFilter] = useState<string>('ALL');
  const [reqFilter, setReqFilter] = useState<'ALL' | RescheduleStatus>('ALL');
  const [expandedDayIso, setExpandedDayIso] = useState<string | null>(null);

  // Month/Year picker popover state
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [pickerYear, setPickerYear] = useState<number>(() => initialManila.getFullYear());
  const datePickerRef = useRef<HTMLDivElement>(null);

  // Selected entry -> opens complete detail pop-up modal
  const [selectedEntry, setSelectedEntry] = useState<UnifiedCalendarEntry | null>(null);
  const [isMutatingSchedule, setIsMutatingSchedule] = useState(false);

  // Schedule Visit Modal (walk-in style creation & edit)
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<BranchScheduleItem | null>(null);
  const [presetScheduleDate, setPresetScheduleDate] = useState<string>(() => todayIso);

  // Reschedule modal state (for ticket assignments)
  const [selectedAssignment, setSelectedAssignment] = useState<CalendarAssignmentItem | null>(null);
  const [proposedDate, setProposedDate] = useState<string>('');
  const [rescheduleReason, setRescheduleReason] = useState<string>('');
  const [isSubmittingReschedule, setIsSubmittingReschedule] = useState(false);

  // Decision note state per request id
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});
  const [decidingId, setDecidingId] = useState<string | null>(null);

  const isLead = currentUser?.role === 'supervisor' || currentUser?.role === 'admin';

  const monthGrid = useMemo(
    () => getMonthGridBounds(cursorYear, cursorMonth),
    [cursorYear, cursorMonth]
  );
  const weekGrid = useMemo(() => getWeekBounds(weekAnchorIso), [weekAnchorIso]);

  const activeRange = useMemo(() => {
    if (viewMode === 'week') {
      return { dateFrom: weekGrid.dateFrom, dateTo: weekGrid.dateTo };
    }
    return { dateFrom: monthGrid.dateFrom, dateTo: monthGrid.dateTo };
  }, [viewMode, monthGrid.dateFrom, monthGrid.dateTo, weekGrid.dateFrom, weekGrid.dateTo]);

  useEffect(() => {
    fetchCalendarApi(activeRange.dateFrom, activeRange.dateTo, true);
    fetchRescheduleRequestsApi();
    if (fetchQueueApi) void fetchQueueApi();
  }, [
    activeRange.dateFrom,
    activeRange.dateTo,
    fetchCalendarApi,
    fetchRescheduleRequestsApi,
    fetchQueueApi,
  ]);

  // Escape & click-outside dismissal for Date Picker and Reschedule Modal
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (selectedAssignment && !isSubmittingReschedule) {
          setSelectedAssignment(null);
        } else if (datePickerOpen) {
          setDatePickerOpen(false);
        }
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      if (
        datePickerOpen &&
        datePickerRef.current &&
        !datePickerRef.current.contains(e.target as Node)
      ) {
        setDatePickerOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onMouseDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onMouseDown);
    };
  }, [selectedAssignment, isSubmittingReschedule, datePickerOpen]);

  const hubOptions = useMemo(() => {
    const set = new Set<string>();
    for (const item of calendarData?.assignments || []) {
      if (item.location_name) set.add(item.location_name);
    }
    for (const sched of calendarData?.schedules || []) {
      if (sched.location_name) set.add(sched.location_name);
    }
    return Array.from(set).sort();
  }, [calendarData?.assignments, calendarData?.schedules]);

  const filteredAssignments = useMemo(() => {
    const list = calendarData?.assignments || [];
    if (hubFilter === 'ALL') return list;
    return list.filter((item) => item.location_name === hubFilter);
  }, [calendarData?.assignments, hubFilter]);

  const filteredSchedules = useMemo(() => {
    const list = calendarData?.schedules || [];
    if (hubFilter === 'ALL') return list;
    return list.filter((s) => s.location_name === hubFilter);
  }, [calendarData?.schedules, hubFilter]);

  // Unify schedules + assignments per date (deduplicating schedule-linked tickets)
  const { entriesByDate, agendaGroups } = useMemo(() => {
    const map = new Map<string, UnifiedCalendarEntry[]>();
    const assignmentByTicketId = new Map<string, CalendarAssignmentItem>();

    for (const a of filteredAssignments) {
      assignmentByTicketId.set(a.ticket_id, a);
    }

    const handledTicketIds = new Set<string>();

    for (const sched of filteredSchedules) {
      const linkedAssign = sched.ticket_id
        ? assignmentByTicketId.get(sched.ticket_id) ?? null
        : null;
      if (sched.ticket_id && linkedAssign) {
        handledTicketIds.add(sched.ticket_id);
      }
      const keyDate = linkedAssign?.scheduled_date || sched.scheduled_date;
      const arr = map.get(keyDate) || [];
      arr.push({
        key: `sched-${sched.id}`,
        technicianId: sched.technician_id,
        technicianName: sched.technician_name,
        technicianAvatar: sched.technician_avatar,
        technicianStaffTitle: sched.technician_staff_title,
        technicianAvailability: sched.technician_availability_status,
        locationName: linkedAssign?.location_name || sched.location_name,
        scheduledDate: keyDate,
        status: linkedAssign?.status || sched.status,
        ticketId: sched.ticket_id,
        ticketCode: sched.ticket_code || linkedAssign?.ticket_code,
        visitType: sched.visit_type,
        schedule: sched,
        assignment: linkedAssign,
      });
      map.set(keyDate, arr);
    }

    for (const item of filteredAssignments) {
      if (handledTicketIds.has(item.ticket_id)) continue;
      if (!item.scheduled_date) continue;
      const arr = map.get(item.scheduled_date) || [];
      arr.push({
        key: `ticket-${item.ticket_id}`,
        technicianId: item.assignee_id,
        technicianName: item.assignee_name,
        technicianAvatar: item.assignee_avatar,
        technicianStaffTitle: item.assignee_staff_title,
        technicianAvailability: item.assignee_availability_status,
        locationName: item.location_name,
        scheduledDate: item.scheduled_date,
        status: item.status,
        ticketId: item.ticket_id,
        ticketCode: item.ticket_code,
        visitType: item.task_name || item.task_code,
        schedule: null,
        assignment: item,
      });
      map.set(item.scheduled_date, arr);
    }

    const groups = Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([dateKey, entries]) => ({ dateKey, entries }));

    return {
      entriesByDate: map,
      agendaGroups: groups,
    };
  }, [filteredAssignments, filteredSchedules]);

  const filteredRequests = useMemo(() => {
    if (reqFilter === 'ALL') return rescheduleRequests;
    return rescheduleRequests.filter((r) => r.status === reqFilter);
  }, [rescheduleRequests, reqFilter]);

  const unscheduledAssignments = useMemo(
    () =>
      filteredAssignments.filter(
        (item) => !item.scheduled_date && item.status !== 'CLSD' && item.status !== 'RESL'
      ),
    [filteredAssignments]
  );

  const unscheduledTicketOptions = useMemo<UnscheduledTicketOption[]>(() => {
    const byId = new Map<string, UnscheduledTicketOption>();
    for (const item of calendarData?.assignments || []) {
      if (item.status === 'CLSD' || item.status === 'RESL') continue;
      byId.set(item.ticket_id, {
        ticketId: item.ticket_id,
        ticketCode: item.ticket_code,
        locationName: item.location_name || 'Branch',
        requestorName: item.requestor_name || 'Requestor',
        taskLabel: item.task_name || item.task_code || 'IT Support',
        assignedTechId: item.assignee_id,
        assignedTechName: item.assignee_name,
        scheduledDate: item.scheduled_date,
        status: item.status,
        mode: item.mode,
      });
    }
    for (const t of tickets || []) {
      if (t.status === 'CLSD' || t.status === 'RESL') continue;
      const techId = t.assigned_tech_id || t.workedById || null;
      if (!byId.has(t.id)) {
        byId.set(t.id, {
          ticketId: t.id,
          ticketCode: t.ticketCode,
          locationName: t.location || 'Branch',
          requestorName: t.requestor || 'Requestor',
          taskLabel: t.task || 'IT Support',
          description: t.description,
          assignedTechId: techId,
          assignedTechName: t.workedBy || null,
          scheduledDate: t.scheduledDate || null,
          status: t.status,
          mode: t.mode,
        });
      }
    }
    const allOpts = Array.from(byId.values());
    if (isLead) return allOpts;
    return allOpts.filter((opt) => opt.assignedTechId === currentUser?.id);
  }, [calendarData?.assignments, tickets, isLead, currentUser?.id]);

  const handleNavigatePrev = () => {
    setDatePickerOpen(false);
    if (viewMode === 'week') {
      const [y, m, d] = weekAnchorIso.split('-').map(Number);
      const dt = new Date(y, m - 1, d - 7);
      setWeekAnchorIso(toIsoDate(dt));
      setCursorYear(dt.getFullYear());
      setCursorMonth(dt.getMonth());
    } else {
      const prev = new Date(cursorYear, cursorMonth - 1, 1);
      setCursorYear(prev.getFullYear());
      setCursorMonth(prev.getMonth());
    }
  };

  const handleNavigateNext = () => {
    setDatePickerOpen(false);
    if (viewMode === 'week') {
      const [y, m, d] = weekAnchorIso.split('-').map(Number);
      const dt = new Date(y, m - 1, d + 7);
      setWeekAnchorIso(toIsoDate(dt));
      setCursorYear(dt.getFullYear());
      setCursorMonth(dt.getMonth());
    } else {
      const next = new Date(cursorYear, cursorMonth + 1, 1);
      setCursorYear(next.getFullYear());
      setCursorMonth(next.getMonth());
    }
  };

  const handleToday = () => {
    setDatePickerOpen(false);
    const now = getManilaNow();
    setCursorYear(now.getFullYear());
    setCursorMonth(now.getMonth());
    setPickerYear(now.getFullYear());
    setWeekAnchorIso(toIsoDate(now));
  };

  const handleSelectMonthYear = (year: number, monthIdx: number) => {
    setCursorYear(year);
    setCursorMonth(monthIdx);
    setWeekAnchorIso(toIsoDate(new Date(year, monthIdx, 1)));
    setDatePickerOpen(false);
  };

  const openCreateScheduleModal = (presetDate?: string) => {
    setDatePickerOpen(false);
    setSelectedEntry(null);
    setEditingSchedule(null);
    const safePreset = presetDate && presetDate >= todayIso ? presetDate : todayIso;
    setPresetScheduleDate(safePreset);
    setScheduleModalOpen(true);
  };

  const openEditScheduleModal = (sched: BranchScheduleItem) => {
    setSelectedEntry(null);
    setEditingSchedule(sched);
    setPresetScheduleDate(sched.scheduled_date);
    setScheduleModalOpen(true);
  };

  const handleOpenReschedule = (item: CalendarAssignmentItem) => {
    setSelectedEntry(null);
    setSelectedAssignment(item);
    const defaultNext =
      item.scheduled_date && item.scheduled_date >= todayIso
        ? item.scheduled_date
        : getManilaDateIso(1);
    setProposedDate(defaultNext);
    setRescheduleReason('');
  };

  const handleSubmitReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAssignment || !proposedDate) return;
    if (proposedDate < todayIso) {
      addToast('Invalid Date', 'Proposed reschedule date cannot be in the past.', 'warning');
      return;
    }
    setIsSubmittingReschedule(true);
    try {
      const ok = await rescheduleAssignmentApi(
        selectedAssignment.ticket_id,
        {
          proposed_date: proposedDate,
          reason: rescheduleReason.trim() ? rescheduleReason.trim() : null,
        },
        {
          dateFrom: activeRange.dateFrom,
          dateTo: activeRange.dateTo,
          includeUndated: true,
        }
      );
      if (ok) setSelectedAssignment(null);
    } finally {
      setIsSubmittingReschedule(false);
    }
  };

  const handleDecision = async (requestId: string, decision: 'approve' | 'reject') => {
    setDecidingId(requestId);
    try {
      const note = decisionNotes[requestId]?.trim();
      await decideRescheduleRequestApi(
        requestId,
        { decision, note: note ? note : null },
        {
          dateFrom: activeRange.dateFrom,
          dateTo: activeRange.dateTo,
          includeUndated: true,
        }
      );
    } finally {
      setDecidingId(null);
    }
  };

  const handleDeleteSchedule = async (sched: BranchScheduleItem) => {
    setIsMutatingSchedule(true);
    try {
      const ok = await deleteBranchScheduleApi(sched.id, {
        dateFrom: activeRange.dateFrom,
        dateTo: activeRange.dateTo,
        includeUndated: true,
      });
      if (ok) setSelectedEntry(null);
    } finally {
      setIsMutatingSchedule(false);
    }
  };

  const headerTitle = new Date(cursorYear, cursorMonth, 1).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });

  const staffList = calendarData?.staff ?? [];
  const hubCoverageStaff = staffList.filter(
    (m) => m.role !== 'supervisor' && m.full_name.trim().toLowerCase() !== 'general it pool'
  );
  const availableStaffCount = hubCoverageStaff.filter((m) => m.availability_status === 'available').length;

  return (
    <div className="space-y-4 pb-8">
      {/* Slim Calendar Toolbar — kept below TopHeader (z-20) so Month/Year picker floats above grid without covering header popovers */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 relative z-20">
        <div className="flex items-center gap-2.5">
          <div className="inline-flex items-center gap-1 relative" ref={datePickerRef}>
            <button
              type="button"
              onClick={handleNavigatePrev}
              className="p-1.5 rounded-lg hover:bg-surface border border-transparent hover:border-line text-ink-muted transition-colors press-fx"
              aria-label="Previous period"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setPickerYear(cursorYear);
                setDatePickerOpen((v) => !v);
              }}
              aria-expanded={datePickerOpen}
              aria-haspopup="dialog"
              aria-label="Choose month and year"
              className="px-2.5 py-1 rounded-xl hover:bg-surface border border-transparent hover:border-line text-base sm:text-lg font-extrabold text-ink tracking-tight inline-flex items-center gap-1.5 transition-colors press-fx"
            >
              <span>{headerTitle}</span>
              <ChevronDown
                className={`w-4 h-4 text-ink-subtle transition-transform ${
                  datePickerOpen ? 'rotate-180 text-orange-500' : ''
                }`}
              />
            </button>
            <button
              type="button"
              onClick={handleNavigateNext}
              className="p-1.5 rounded-lg hover:bg-surface border border-transparent hover:border-line text-ink-muted transition-colors press-fx"
              aria-label="Next period"
            >
              <ChevronRight className="w-4 h-4" />
            </button>

            {datePickerOpen && (
              <div
                role="dialog"
                aria-label="Select month and year"
                className="absolute left-0 top-full mt-2 z-50 w-64 bg-surface border border-line rounded-2xl shadow-2xl p-3.5 space-y-3 animate-fade-in"
              >
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => setPickerYear((y) => y - 1)}
                    aria-label="Previous year"
                    className="p-1 rounded-lg hover:bg-canvas text-ink-muted press-fx"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="text-xs font-extrabold text-ink tabular-nums">{pickerYear}</span>
                  <button
                    type="button"
                    onClick={() => setPickerYear((y) => y + 1)}
                    aria-label="Next year"
                    className="p-1 rounded-lg hover:bg-canvas text-ink-muted press-fx"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  {MONTH_SHORT.map((label, idx) => {
                    const isSelected = pickerYear === cursorYear && idx === cursorMonth;
                    return (
                      <button
                        key={label}
                        type="button"
                        onClick={() => handleSelectMonthYear(pickerYear, idx)}
                        className={`py-1.5 rounded-xl text-xs font-bold transition-colors press-fx ${
                          isSelected
                            ? 'bg-orange-500 text-white shadow-2xs'
                            : 'bg-canvas hover:bg-orange-50 dark:hover:bg-orange-500/15 text-ink hover:text-orange-600'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={handleToday}
                  className="w-full py-1.5 rounded-xl bg-canvas hover:bg-line-subtle border border-line text-[11px] font-bold text-ink transition-colors"
                >
                  Jump to Today
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleToday}
            className="px-3 py-1.5 rounded-xl bg-surface hover:bg-canvas border border-line text-xs font-bold text-ink shadow-2xs transition-colors press-fx"
          >
            Today
          </button>

          {isLoadingCalendar && <Loader2 className="w-4 h-4 text-orange-500 animate-spin" />}
        </div>

        {/* Right Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center bg-surface p-1 rounded-xl border border-line shadow-2xs">
            {(['month', 'week', 'agenda'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setViewMode(mode)}
                className={`px-3 py-1 rounded-lg text-xs font-bold capitalize transition-all duration-150 ${
                  viewMode === mode
                    ? 'bg-orange-500 text-white shadow-2xs'
                    : 'text-ink-subtle hover:text-ink'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter by terminal hub"
            value={hubFilter}
            onChange={(e) => setHubFilter(e.target.value)}
            className="px-3 py-1.5 rounded-xl bg-surface border border-line text-xs font-semibold text-ink focus:outline-none focus:border-orange-500 shadow-2xs"
          >
            <option value="ALL">All Terminal Hubs</option>
            {hubOptions.map((hub) => (
              <option key={hub} value={hub}>
                {hub}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => {
              fetchCalendarApi(activeRange.dateFrom, activeRange.dateTo, true);
              fetchRescheduleRequestsApi();
            }}
            className="p-2 rounded-xl bg-surface hover:bg-canvas border border-line text-ink-muted press-fx transition-colors shadow-2xs"
            aria-label="Refresh calendar"
            title="Refresh calendar"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${isLoadingCalendar ? 'animate-spin text-orange-500' : ''}`}
            />
          </button>

          {(isLead || unscheduledTicketOptions.length > 0) && (
            <button
              type="button"
              onClick={() => openCreateScheduleModal(todayIso)}
              className="px-3.5 py-1.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm transition-colors press-fx"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Schedule Visit</span>
            </button>
          )}
        </div>
      </div>

      {calendarError && (
        <div
          role="alert"
          className="relative z-10 bg-rose-50 border border-rose-200 rounded-2xl p-4 flex items-center gap-2 text-xs text-rose-700"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{calendarError}</span>
        </div>
      )}

      {/* 2-Zone Bento Layout */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start relative z-10">
        {/* LEFT MAIN CALENDAR CANVAS (8 Columns) */}
        <div className="xl:col-span-8 space-y-4">
          {viewMode === 'month' && (
            <div className="bg-surface border border-line rounded-2xl shadow-card overflow-hidden">
              <div className="sm:hidden px-3 py-1.5 bg-canvas border-b border-line text-[11px] font-semibold text-ink-subtle flex items-center justify-between">
                <span>Swipe sideways to view Fri–Sun</span>
                <span className="text-orange-600 font-bold">Mon–Sun →</span>
              </div>
              <div className="overflow-x-auto">
                <div className="min-w-[640px]">
                  <div className="grid grid-cols-7 border-b border-line bg-canvas/50">
                    {WEEKDAYS.map((day) => (
                      <div
                        key={day}
                        className="py-2.5 px-3 text-[11px] font-bold uppercase tracking-wider text-ink-subtle"
                      >
                        {day}
                      </div>
                    ))}
                  </div>
                  <div className="grid grid-cols-7 divide-x divide-y divide-line-subtle">
                    {monthGrid.days.map((cell) => {
                      const dayEntries = entriesByDate.get(cell.iso) || [];
                      const isToday = cell.iso === todayIso;
                      const isExpanded = expandedDayIso === cell.iso;
                      const visibleEntries = isExpanded ? dayEntries : dayEntries.slice(0, 6);
                      const hiddenCount = dayEntries.length - visibleEntries.length;

                      return (
                        <div
                          key={cell.iso}
                          className={`min-h-[108px] p-2.5 flex flex-col justify-between gap-2 relative group/cell ${
                            cell.inMonth ? 'bg-surface' : 'bg-canvas/40'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span
                              className={`text-xs font-semibold tabular-nums inline-flex items-center justify-center ${
                                isToday
                                  ? 'w-6 h-6 rounded-full bg-orange-50 dark:bg-orange-950/60 border border-orange-400 text-orange-600 font-bold'
                                  : cell.inMonth
                                    ? 'text-ink'
                                    : 'text-ink-faint'
                              }`}
                            >
                              {cell.dayNum}
                            </span>

                            <div className="flex items-center gap-1">
                              {dayEntries.length > 0 && (
                                <span className="text-[10px] font-bold text-ink-faint tabular-nums">
                                  {dayEntries.length}
                                </span>
                              )}
                              {(isLead || unscheduledTicketOptions.length > 0) && cell.iso >= todayIso && (
                                <button
                                  type="button"
                                  onClick={() => openCreateScheduleModal(cell.iso)}
                                  aria-label={`Schedule visit on ${cell.iso}`}
                                  title={`Schedule visit on ${cell.iso}`}
                                  className="opacity-0 group-hover/cell:opacity-100 focus:opacity-100 p-0.5 rounded-md bg-canvas hover:bg-orange-500 text-ink-subtle hover:text-white border border-line hover:border-orange-500 transition-all"
                                >
                                  <Plus className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Clean Technician Profile Avatar Cluster (Zero ticket code or calendar icon clutter) */}
                          {dayEntries.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1 pt-1">
                              {visibleEntries.map((entry) => {
                                const { isDone, isVisited, isMissed } = getEntryVisualState(entry, todayIso);
                                return (
                                  <button
                                    key={entry.key}
                                    type="button"
                                    onClick={() => setSelectedEntry(entry)}
                                    data-schedule-state={isMissed ? 'missed' : isDone ? 'done' : isVisited ? 'visited' : 'active'}
                                    aria-label={`${entry.technicianName} — ${entry.locationName || 'Branch'} (${entry.status})${isMissed ? ' — Missed date' : isDone ? ' — Done' : isVisited ? ' — Site visited' : ''}`}
                                    title={`${entry.technicianName} • ${entry.locationName || 'Branch'} (${entry.status})${isMissed ? ' • Missed date' : isDone ? ' • Done' : isVisited ? ' • Site visited (ongoing)' : ''}`}
                                    className="relative rounded-full focus:outline-none focus:ring-2 focus:ring-orange-500 transition-transform hover:scale-110 hover:z-10"
                                  >
                                    <StaffAvatar
                                      name={entry.technicianName}
                                      avatarUrl={entry.technicianAvatar}
                                      size="sm"
                                      className={getAvatarRingClass(entry.status, isMissed, isVisited)}
                                    />
                                    <span
                                      className={`w-2.5 h-2.5 rounded-full border-2 border-surface absolute -bottom-0.5 -right-0.5 ${getAvatarStatusDot(
                                        entry.status,
                                        isMissed,
                                        isVisited
                                      )}`}
                                    />
                                  </button>
                                );
                              })}
                              {hiddenCount > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setExpandedDayIso(cell.iso)}
                                  aria-label={`Show ${hiddenCount} more scheduled technicians on ${cell.iso}`}
                                  className="w-7 h-7 rounded-full bg-canvas hover:bg-orange-50 border border-line text-[10px] font-bold text-ink-muted hover:text-orange-600 flex items-center justify-center transition-colors"
                                >
                                  +{hiddenCount}
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
              <div className="px-4 py-2 border-t border-line bg-canvas/40 flex flex-wrap items-center gap-4 text-[11px] text-ink-subtle">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-sky-500" />
                  Scheduled
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-orange-500" />
                  In Progress
                </span>
                <span className="inline-flex items-center gap-1.5 font-semibold text-yellow-700 dark:text-yellow-300">
                  <span className="w-2.5 h-2.5 rounded-full bg-yellow-400 ring-2 ring-yellow-300/60" />
                  Missed Date
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-zinc-400" />
                  Done (Grayed)
                </span>
              </div>
            </div>
          )}

          {viewMode === 'week' && (
            <div className="bg-surface border border-line rounded-2xl shadow-card overflow-hidden">
              <div className="grid grid-cols-1 md:grid-cols-7 divide-y md:divide-y-0 md:divide-x divide-line-subtle">
                {weekGrid.days.map((col) => {
                  const dayEntries = entriesByDate.get(col.iso) || [];
                  const isToday = col.iso === todayIso;
                  return (
                    <div key={col.iso} className="min-h-[300px] flex flex-col">
                      <div
                        className={`px-3 py-2.5 border-b border-line flex items-center justify-between ${
                          isToday ? 'bg-orange-50/80 dark:bg-orange-950/30' : 'bg-canvas/50'
                        }`}
                      >
                        <span className="text-[11px] font-bold uppercase tracking-wider text-ink-subtle">
                          {col.label}
                        </span>
                        <span
                          className={`text-xs font-extrabold tabular-nums ${
                            isToday ? 'text-orange-600' : 'text-ink'
                          }`}
                        >
                          {col.dayNum}
                        </span>
                      </div>
                      <div className="p-2.5 space-y-2 flex-1">
                        {dayEntries.length === 0 ? (
                          <p className="text-[11px] text-ink-faint text-center py-6">No visits</p>
                        ) : (
                          dayEntries.map((entry) => {
                            const { isVisited, isMissed } = getEntryVisualState(entry, todayIso);
                            const canQuickResched = Boolean(
                              entry.assignment &&
                                (isLead || entry.technicianId === currentUser?.id) &&
                                entry.assignment.status !== 'RESL' &&
                                entry.assignment.status !== 'CLSD'
                            );
                            return (
                              <div
                                key={entry.key}
                                className={`w-full p-2 rounded-xl border text-[11px] flex items-center gap-1.5 transition-all ${getStatusBorderStyle(
                                  entry.status,
                                  isMissed,
                                  isVisited
                                )}`}
                              >
                                <button
                                  type="button"
                                  onClick={() => setSelectedEntry(entry)}
                                  className="min-w-0 flex-1 text-left flex items-center gap-2 press-fx"
                                >
                                  <div className="relative shrink-0">
                                    <StaffAvatar
                                      name={entry.technicianName}
                                      avatarUrl={entry.technicianAvatar}
                                      size="xs"
                                      className={getAvatarRingClass(entry.status, isMissed, isVisited)}
                                    />
                                    <span
                                      className={`w-2 h-2 rounded-full border border-surface absolute -bottom-0.5 -right-0.5 ${getAvatarStatusDot(
                                        entry.status,
                                        isMissed,
                                        isVisited
                                      )}`}
                                    />
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <div className="font-bold truncate">{entry.technicianName}</div>
                                    <div className="text-[10px] opacity-85 truncate">
                                      {entry.locationName || entry.visitType || 'Branch'}
                                      {isMissed ? ' • Missed' : isVisited ? ' • Visited' : ''}
                                    </div>
                                  </div>
                                </button>
                                {canQuickResched && (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenReschedule(entry.assignment!)}
                                    title="Reschedule visit"
                                    aria-label={`Reschedule ${entry.ticketCode || entry.technicianName}`}
                                    className="px-1.5 py-1 rounded-lg bg-surface hover:bg-orange-500 text-orange-600 hover:text-white border border-line text-[10px] font-bold shrink-0 transition-colors"
                                  >
                                    Reschedule
                                  </button>
                                )}
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {viewMode === 'agenda' && (
            <div className="bg-surface border border-line rounded-2xl p-5 shadow-card space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-line-subtle">
                <div className="flex items-center gap-2">
                  <CalendarIcon className="w-4 h-4 text-orange-500" />
                  <h3 className="text-sm font-bold text-ink">
                    Agenda Timeline (
                    {agendaGroups.reduce((acc, g) => acc + g.entries.length, 0)})
                  </h3>
                </div>
              </div>
              {agendaGroups.length === 0 ? (
                <p className="text-xs text-ink-subtle py-8 text-center">
                  No scheduled visits or assignments found in this date range.
                </p>
              ) : (
                agendaGroups.map(({ dateKey, entries }) => (
                  <div key={dateKey} className="space-y-2">
                    <span className="inline-block px-2.5 py-1 rounded-lg bg-canvas border border-line text-xs font-mono font-bold text-ink">
                      {dateKey}
                    </span>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {entries.map((entry) => {
                        const { isDone, isVisited, isMissed } = getEntryVisualState(entry, todayIso);
                        const canQuickResched = Boolean(
                          entry.assignment &&
                            (isLead || entry.technicianId === currentUser?.id) &&
                            entry.assignment.status !== 'RESL' &&
                            entry.assignment.status !== 'CLSD'
                        );
                        return (
                          <div
                            key={entry.key}
                            className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 transition-all ${getStatusBorderStyle(
                              entry.status,
                              isMissed,
                              isVisited
                            )}`}
                          >
                            <button
                              type="button"
                              onClick={() => setSelectedEntry(entry)}
                              className="flex items-center gap-3 min-w-0 flex-1 text-left press-fx"
                            >
                              <div className="relative shrink-0">
                                <StaffAvatar
                                  name={entry.technicianName}
                                  avatarUrl={entry.technicianAvatar}
                                  size="sm"
                                  className={getAvatarRingClass(entry.status, isMissed, isVisited)}
                                />
                                <span
                                  className={`w-2.5 h-2.5 rounded-full border-2 border-surface absolute -bottom-0.5 -right-0.5 ${getAvatarStatusDot(
                                    entry.status,
                                    isMissed,
                                    isVisited
                                  )}`}
                                />
                              </div>
                              <div className="min-w-0">
                                <div className="text-xs font-bold truncate">
                                  {entry.technicianName}
                                </div>
                                <div className="text-[11px] opacity-85 truncate">
                                  {entry.locationName || 'Branch'}
                                  {entry.visitType ? ` • ${entry.visitType}` : ''}
                                </div>
                              </div>
                            </button>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {canQuickResched && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenReschedule(entry.assignment!)}
                                  className="px-2 py-1 rounded-lg bg-surface hover:bg-orange-500 text-orange-600 hover:text-white border border-line text-[10px] font-bold transition-colors press-fx"
                                >
                                  Reschedule
                                </button>
                              )}
                              <span
                                className={`px-2 py-0.5 rounded-full border text-[10px] font-bold capitalize shrink-0 ${
                                  isMissed
                                    ? 'bg-yellow-400/25 border-yellow-400 text-yellow-900 dark:text-yellow-200'
                                    : isDone
                                      ? 'bg-zinc-200/70 border-zinc-300 text-zinc-700 dark:bg-zinc-800 dark:border-zinc-600 dark:text-zinc-300'
                                      : isVisited
                                        ? 'bg-teal-100 border-teal-300 text-teal-800 dark:bg-teal-950/60 dark:border-teal-700 dark:text-teal-200'
                                        : 'bg-surface border-line text-ink-muted'
                                }`}
                              >
                                {isMissed ? 'Missed' : isVisited && !isDone ? 'Visited' : entry.status}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* RIGHT RAIL (4 Columns) */}
        <div className="xl:col-span-4 space-y-4">
          {unscheduledAssignments.length > 0 && (
            <div className="bg-surface border border-amber-300/80 dark:border-amber-800/70 rounded-2xl p-5 shadow-card space-y-3">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-line-subtle">
                <h3 className="text-sm font-bold text-ink">
                  Needs Visit Date ({unscheduledAssignments.length})
                </h3>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-200">
                  Unscheduled
                </span>
              </div>
              <div className="space-y-2 max-h-[240px] overflow-y-auto pr-0.5">
                {unscheduledAssignments.map((item) => {
                  const canSchedule = item.assignee_id === currentUser?.id;
                  return (
                    <div
                      key={item.ticket_id}
                      className="p-2.5 rounded-xl bg-canvas border border-line flex items-center justify-between gap-2 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedTicketId(item.ticket_id)}
                        className="text-left min-w-0 flex-1 hover:underline"
                      >
                        <div className="font-mono font-bold text-ink truncate">
                          {item.ticket_code} • {item.location_name || 'Branch'}
                        </div>
                        <div className="text-[11px] text-ink-subtle truncate">
                          {item.assignee_name}
                          {item.requestor_name ? ` • ${item.requestor_name}` : ''}
                        </div>
                      </button>
                      {canSchedule && (
                        <button
                          type="button"
                          onClick={() => handleOpenReschedule(item)}
                          className="px-2.5 py-1 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-[11px] font-bold shrink-0 press-fx"
                        >
                          Set Date
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 1. Upcoming & Reschedules */}
          <div className="bg-surface border border-line rounded-2xl p-5 shadow-card space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-ink">
                Upcoming &amp; Reschedules ({filteredRequests.length})
              </h3>
            </div>

            <div className="grid grid-cols-4 gap-1 p-1 bg-canvas border border-line rounded-xl">
              {(['ALL', 'pending', 'approved', 'rejected'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setReqFilter(tab)}
                  className={`py-1 rounded-lg text-[11px] font-bold transition-all duration-150 ${
                    reqFilter === tab
                      ? 'bg-orange-500 text-white shadow-2xs'
                      : 'text-ink-subtle hover:text-ink'
                  }`}
                >
                  {tab === 'ALL' ? 'All' : tab.charAt(0).toUpperCase() + tab.slice(1)}
                </button>
              ))}
            </div>

            {filteredRequests.length === 0 ? (
              <div className="py-7 text-center bg-canvas/50 rounded-xl border border-dashed border-line space-y-1">
                <CalendarClock className="w-6 h-6 text-ink-faint mx-auto" />
                <p className="text-xs font-bold text-ink">No reschedule requests.</p>
                <p className="text-[11px] text-ink-subtle">Schedule changes appear here for approval.</p>
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[360px] overflow-y-auto pr-0.5">
                {filteredRequests.map((req) => {
                  const dateLabel = req.proposed_date
                    ? new Date(req.proposed_date + 'T00:00:00')
                    : null;
                  const monthTag =
                    dateLabel && !isNaN(dateLabel.getTime())
                      ? dateLabel.toLocaleDateString('en-US', { month: 'short' })
                      : 'TBD';
                  const dayTag =
                    dateLabel && !isNaN(dateLabel.getTime())
                      ? String(dateLabel.getDate()).padStart(2, '0')
                      : '--';

                  return (
                    <div
                      key={req.id}
                      className="p-3 rounded-xl bg-canvas/70 border border-line space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <div className="w-10 h-10 rounded-xl bg-surface border border-line flex flex-col items-center justify-center shrink-0 leading-none">
                            <span className="text-[9px] font-bold uppercase text-ink-faint">
                              {monthTag}
                            </span>
                            <span className="text-xs font-extrabold text-ink tabular-nums mt-0.5">
                              {dayTag}
                            </span>
                          </div>
                          <div className="min-w-0">
                            <span className="font-mono text-xs font-bold text-ink">
                              {req.ticket_code}
                            </span>
                            <p className="text-[11px] text-ink-subtle truncate mt-0.5">
                              {req.requester_name} • {req.original_date || 'Unscheduled'} →{' '}
                              <strong className="text-ink">{req.proposed_date}</strong>
                            </p>
                          </div>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold capitalize border shrink-0 ${
                            req.status === 'approved'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : req.status === 'rejected'
                                ? 'bg-rose-50 text-rose-700 border-rose-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                          }`}
                        >
                          {req.status}
                        </span>
                      </div>

                      {req.reason && (
                        <p className="text-[11px] text-ink-muted italic pl-12">
                          &ldquo;{req.reason}&rdquo;
                        </p>
                      )}

                      {req.decision_by_name && (
                        <p className="text-[10px] text-ink-faint pl-12">
                          Reviewed by {req.decision_by_name}
                          {req.decision_note ? `: ${req.decision_note}` : ''}
                        </p>
                      )}

                      {isLead && req.status === 'pending' && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-line-subtle">
                          <input
                            type="text"
                            aria-label={`Decision note for ${req.ticket_code}`}
                            maxLength={250}
                            value={decisionNotes[req.id] || ''}
                            onChange={(e) =>
                              setDecisionNotes((prev) => ({
                                ...prev,
                                [req.id]: e.target.value,
                              }))
                            }
                            placeholder="Optional note..."
                            className="flex-1 min-w-[110px] px-2.5 py-1 rounded-lg bg-surface border border-line text-xs text-ink placeholder:text-ink-faint focus:outline-none focus:border-orange-500"
                          />
                          <button
                            type="button"
                            disabled={decidingId === req.id}
                            onClick={() => handleDecision(req.id, 'approve')}
                            className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1 press-fx disabled:opacity-50"
                          >
                            <Check className="w-3 h-3" />
                            <span>Approve</span>
                          </button>
                          <button
                            type="button"
                            disabled={decidingId === req.id}
                            onClick={() => handleDecision(req.id, 'reject')}
                            className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold inline-flex items-center gap-1 press-fx disabled:opacity-50"
                          >
                            <X className="w-3 h-3" />
                            <span>Reject</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 2. Hub Coverage Today */}
          <div className="bg-surface border border-line rounded-2xl p-5 shadow-card space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-line-subtle">
              <h3 className="text-sm font-bold text-ink">Hub Coverage Today</h3>
              <span className="text-[11px] font-semibold text-emerald-700 tabular-nums">
                {availableStaffCount}/{hubCoverageStaff.length} Available
              </span>
            </div>

            {hubCoverageStaff.length === 0 ? (
              <p className="text-xs text-ink-subtle py-2">No staff roster data available.</p>
            ) : (
              <div className="space-y-2.5">
                {hubCoverageStaff.map((member) => {
                  const meta = getAvailabilityMeta(member.availability_status);
                  return (
                    <div
                      key={member.id}
                      className="flex items-center justify-between gap-2 text-xs"
                      title={member.availability_note || undefined}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className={`w-2 h-2 rounded-full shrink-0 ${meta.dotClass}`} />
                        <div className="min-w-0">
                          <p className="font-bold text-ink truncate">{member.full_name}</p>
                          {member.availability_note && (
                            <p className="text-[10px] text-ink-subtle truncate">
                              {member.availability_note}
                            </p>
                          )}
                        </div>
                      </div>
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border shrink-0 ${meta.badgeClass}`}
                      >
                        {meta.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Reschedule Modal (portaled to document.body) */}
      {selectedAssignment &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-fade-in"
            role="dialog"
            aria-modal="true"
            aria-label="Reschedule assignment"
          >
            <div
              className="fixed inset-0"
              onClick={() => !isSubmittingReschedule && setSelectedAssignment(null)}
              aria-hidden="true"
            />
            <form
              onSubmit={handleSubmitReschedule}
              className="relative z-10 w-full max-w-md bg-surface border border-line rounded-2xl shadow-2xl overflow-hidden"
            >
              <div className="flex items-center justify-between px-5 py-4 bg-canvas border-b border-line">
                <div className="flex items-center gap-2">
                  <CalendarClock className="w-4 h-4 text-orange-500" />
                  <h3 className="text-sm font-bold text-ink">
                    {!selectedAssignment.scheduled_date
                      ? 'Set Planned Visit Date'
                      : isLead
                        ? 'Move Schedule'
                        : 'Request Reschedule'}{' '}
                    — {selectedAssignment.ticket_code}
                  </h3>
                </div>
                <button
                  type="button"
                  disabled={isSubmittingReschedule}
                  onClick={() => setSelectedAssignment(null)}
                  className="p-1.5 rounded-lg text-ink-faint hover:text-ink hover:bg-line-subtle transition-colors"
                  aria-label="Close reschedule dialog"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="reschedule-proposed-date" className="block text-xs font-bold text-ink">
                    Proposed Date
                  </label>
                  <input
                    id="reschedule-proposed-date"
                    type="date"
                    required
                    min={todayIso}
                    value={proposedDate}
                    onChange={(e) => setProposedDate(e.target.value)}
                    aria-label="Proposed date"
                    className="w-full px-3 py-2 rounded-xl bg-canvas border border-line text-xs text-ink focus:outline-none focus:border-orange-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="reschedule-reason" className="block text-xs font-bold text-ink">
                    Reason (optional)
                  </label>
                  <textarea
                    id="reschedule-reason"
                    rows={2}
                    maxLength={250}
                    value={rescheduleReason}
                    onChange={(e) => setRescheduleReason(e.target.value)}
                    placeholder="e.g., Waiting on parts..."
                    className="w-full px-3 py-2 rounded-xl bg-canvas border border-line text-xs text-ink placeholder:text-ink-faint focus:outline-none focus:border-orange-500 resize-none"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-line-subtle">
                  <button
                    type="button"
                    disabled={isSubmittingReschedule}
                    onClick={() => setSelectedAssignment(null)}
                    className="px-3.5 py-2 rounded-xl bg-canvas hover:bg-line-subtle border border-line text-ink-muted text-xs font-semibold transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingReschedule || !proposedDate}
                    className="px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-2xs transition-colors press-fx"
                  >
                    {isSubmittingReschedule && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>
                      {!selectedAssignment.scheduled_date
                        ? 'Set Visit Date'
                        : isLead
                          ? 'Confirm Move'
                          : 'Submit Request'}
                    </span>
                  </button>
                </div>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* Complete Details Pop-Up Modal on Avatar Click */}
      <CalendarDetailModal
        entry={selectedEntry}
        currentUserId={currentUser?.id}
        currentUserRole={currentUser?.role}
        isLead={isLead}
        isMutatingSchedule={isMutatingSchedule}
        onClose={() => setSelectedEntry(null)}
        onOpenTicketDrawer={(id) => setSelectedTicketId(id)}
        onOpenWorkbench={(id) => {
          setActiveWorkbenchTicketId(id);
          setActiveView('workbench');
        }}
        onRescheduleAssignment={handleOpenReschedule}
        onEditSchedule={openEditScheduleModal}
        onDeleteSchedule={handleDeleteSchedule}
        onMarkVisited={async (target) => {
          try {
            if (target.assignment) {
              await calendarApi.markVisitComplete(target.assignment.ticket_id);
              addToast(
                'Site Visited',
                `${target.assignment.ticket_code} marked as visited (repair can continue).`,
                'success'
              );
            } else if (target.schedule) {
              await updateBranchScheduleApi(
                target.schedule.id,
                { status: 'completed' },
                {
                  dateFrom: activeRange.dateFrom,
                  dateTo: activeRange.dateTo,
                  includeUndated: true,
                }
              );
              setSelectedEntry(null);
              return;
            }
            setSelectedEntry(null);
            await Promise.all([
              fetchCalendarApi(activeRange.dateFrom, activeRange.dateTo, true),
              fetchQueueApi ? fetchQueueApi() : Promise.resolve(),
            ]);
          } catch (err: unknown) {
            addToast(
              'Action Failed',
              extractApiErrorMessage(err, 'Failed to mark site visit complete'),
              'warning'
            );
          }
        }}
      />

      {/* Detailed Walk-In Style Schedule Visit Modal */}
      <ScheduleVisitModal
        isOpen={scheduleModalOpen}
        editingSchedule={editingSchedule}
        initialDate={presetScheduleDate}
        staffList={staffList}
        isLead={isLead}
        unscheduledTickets={unscheduledTicketOptions}
        onScheduleExistingTicket={async ({ ticketId, scheduledDate, technicianId, reason }) => {
          const opt = unscheduledTicketOptions.find((t) => t.ticketId === ticketId);
          if (opt && !opt.assignedTechId) {
            if (!technicianId) {
              addToast('Technician Required', 'Select a technician to assign.', 'warning');
              return false;
            }
            try {
              await ticketsApi.assignTicket(ticketId, technicianId, scheduledDate);
              addToast(
                'Ticket Scheduled',
                `${opt.ticketCode} assigned and scheduled for ${scheduledDate}.`,
                'success'
              );
              await Promise.all([
                fetchCalendarApi(activeRange.dateFrom, activeRange.dateTo, true),
                fetchQueueApi ? fetchQueueApi() : Promise.resolve(),
              ]);
              return true;
            } catch (err: unknown) {
              addToast(
                'Schedule Failed',
                extractApiErrorMessage(err, 'Failed to assign and schedule ticket'),
                'warning'
              );
              return false;
            }
          }
          const ok = await rescheduleAssignmentApi(
            ticketId,
            { proposed_date: scheduledDate, reason: reason ?? null },
            {
              dateFrom: activeRange.dateFrom,
              dateTo: activeRange.dateTo,
              includeUndated: true,
            }
          );
          if (ok && fetchQueueApi) {
            await fetchQueueApi();
          }
          return ok;
        }}
        onClose={() => {
          setScheduleModalOpen(false);
          setEditingSchedule(null);
        }}
        onCreate={(payload) =>
          createBranchScheduleApi(payload, {
            dateFrom: activeRange.dateFrom,
            dateTo: activeRange.dateTo,
            includeUndated: true,
          })
        }
        onUpdate={(id, payload) =>
          updateBranchScheduleApi(id, payload, {
            dateFrom: activeRange.dateFrom,
            dateTo: activeRange.dateTo,
            includeUndated: true,
          })
        }
      />
    </div>
  );
};
