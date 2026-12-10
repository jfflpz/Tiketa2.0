import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  RefreshCw,
  Check,
  X,
  AlertCircle,
  Loader2,
  MapPin,
  Users,
  CalendarClock,
  ArrowRight,
  Calendar as CalendarIcon,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { getAvailabilityMeta } from '../../utils/availability';
import type { CalendarAssignmentItem, RescheduleStatus } from '../../types/calendar';

const WEEKDAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'] as const;

function getManilaNow(): Date {
  const now = new Date();
  return new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Manila' }));
}

function toIsoDate(dt: Date): string {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getManilaDateIso(offsetDays = 0): string {
  const manila = getManilaNow();
  manila.setDate(manila.getDate() + offsetDays);
  return toIsoDate(manila);
}

function getMonthGridBounds(year: number, monthIdx: number) {
  const firstOfMonth = new Date(year, monthIdx, 1);
  const lastOfMonth = new Date(year, monthIdx + 1, 0);

  // Monday-first grid offset (Mon=0 .. Sun=6)
  const startOffset = (firstOfMonth.getDay() + 6) % 7;
  const gridStart = new Date(year, monthIdx, 1 - startOffset);

  const endOffset = (7 - ((lastOfMonth.getDay() + 6) % 7 + 1)) % 7;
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

function getChipStyle(status: string): string {
  switch (status) {
    case 'RESL':
    case 'CLSD':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200/80 hover:border-emerald-400 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900';
    case 'PROG':
      return 'bg-orange-50 text-orange-800 border-orange-200/80 hover:border-orange-400 dark:bg-orange-950/40 dark:text-orange-300 dark:border-orange-900';
    default:
      return 'bg-indigo-50 text-indigo-800 border-indigo-200/80 hover:border-indigo-400 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-900';
  }
}

export const SharedCalendarView: React.FC = () => {
  const currentUser = useAppStore((state) => state.currentUser);
  const calendarData = useAppStore((state) => state.calendarData);
  const rescheduleRequests = useAppStore((state) => state.rescheduleRequests);
  const isLoadingCalendar = useAppStore((state) => state.isLoadingCalendar);
  const calendarError = useAppStore((state) => state.calendarError);
  const includeUndatedCalendar = useAppStore((state) => state.includeUndatedCalendar);
  const setIncludeUndatedCalendar = useAppStore((state) => state.setIncludeUndatedCalendar);
  const fetchCalendarApi = useAppStore((state) => state.fetchCalendarApi);
  const fetchRescheduleRequestsApi = useAppStore((state) => state.fetchRescheduleRequestsApi);
  const rescheduleAssignmentApi = useAppStore((state) => state.rescheduleAssignmentApi);
  const decideRescheduleRequestApi = useAppStore((state) => state.decideRescheduleRequestApi);
  const setSelectedTicketId = useAppStore((state) => state.setSelectedTicketId);

  const initialManila = useMemo(() => getManilaNow(), []);
  const todayIso = useMemo(() => getManilaDateIso(0), []);

  const [viewMode, setViewMode] = useState<'month' | 'week' | 'agenda'>('month');
  const [cursorYear, setCursorYear] = useState<number>(() => initialManila.getFullYear());
  const [cursorMonth, setCursorMonth] = useState<number>(() => initialManila.getMonth());
  const [weekAnchorIso, setWeekAnchorIso] = useState<string>(() => todayIso);
  const [hubFilter, setHubFilter] = useState<string>('ALL');
  const [reqFilter, setReqFilter] = useState<'ALL' | RescheduleStatus>('ALL');

  // Floating event popover state
  const [activePopoverItem, setActivePopoverItem] = useState<CalendarAssignmentItem | null>(null);
  const popoverContainerRef = useRef<HTMLDivElement>(null);

  // Reschedule modal state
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
    fetchCalendarApi(activeRange.dateFrom, activeRange.dateTo, includeUndatedCalendar);
    fetchRescheduleRequestsApi();
  }, [
    activeRange.dateFrom,
    activeRange.dateTo,
    includeUndatedCalendar,
    fetchCalendarApi,
    fetchRescheduleRequestsApi,
  ]);

  // Escape & click-outside dismissal for popover / modal
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (selectedAssignment && !isSubmittingReschedule) {
          setSelectedAssignment(null);
        } else if (activePopoverItem) {
          setActivePopoverItem(null);
        }
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      if (
        activePopoverItem &&
        popoverContainerRef.current &&
        !popoverContainerRef.current.contains(e.target as Node)
      ) {
        setActivePopoverItem(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onMouseDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onMouseDown);
    };
  }, [selectedAssignment, isSubmittingReschedule, activePopoverItem]);

  const hubOptions = useMemo(() => {
    const set = new Set<string>();
    for (const item of calendarData?.assignments || []) {
      if (item.location_name) set.add(item.location_name);
    }
    return Array.from(set).sort();
  }, [calendarData?.assignments]);

  const filteredAssignments = useMemo(() => {
    const list = calendarData?.assignments || [];
    if (hubFilter === 'ALL') return list;
    return list.filter((item) => item.location_name === hubFilter);
  }, [calendarData?.assignments, hubFilter]);

  const assignmentsByDate = useMemo(() => {
    const map = new Map<string, CalendarAssignmentItem[]>();
    for (const item of filteredAssignments) {
      const key = item.scheduled_date || 'UNSCHEDULED';
      const arr = map.get(key) || [];
      arr.push(item);
      map.set(key, arr);
    }
    return map;
  }, [filteredAssignments]);

  const unscheduledAssignments = assignmentsByDate.get('UNSCHEDULED') || [];

  const agendaGroups = useMemo(() => {
    return Array.from(assignmentsByDate.entries()).sort(([a], [b]) => {
      if (a === 'UNSCHEDULED') return 1;
      if (b === 'UNSCHEDULED') return -1;
      return a.localeCompare(b);
    });
  }, [assignmentsByDate]);

  const filteredRequests = useMemo(() => {
    if (reqFilter === 'ALL') return rescheduleRequests;
    return rescheduleRequests.filter((r) => r.status === reqFilter);
  }, [rescheduleRequests, reqFilter]);

  const handleNavigatePrev = () => {
    setActivePopoverItem(null);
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
    setActivePopoverItem(null);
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
    setActivePopoverItem(null);
    const now = getManilaNow();
    setCursorYear(now.getFullYear());
    setCursorMonth(now.getMonth());
    setWeekAnchorIso(toIsoDate(now));
  };

  const handleOpenReschedule = (item: CalendarAssignmentItem) => {
    setActivePopoverItem(null);
    setSelectedAssignment(item);
    setProposedDate(item.scheduled_date || getManilaDateIso(1));
    setRescheduleReason('');
  };

  const handleSubmitReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAssignment || !proposedDate) return;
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
          includeUndated: includeUndatedCalendar,
        }
      );
      if (ok) {
        setSelectedAssignment(null);
      }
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
          includeUndated: includeUndatedCalendar,
        }
      );
    } finally {
      setDecidingId(null);
    }
  };

  const headerTitle = new Date(cursorYear, cursorMonth, 1).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });

  const staffList = calendarData?.staff ?? [];
  const availableStaffCount = staffList.filter((m) => m.availability_status === 'available').length;
  const undatedCount = calendarData?.undated_count ?? 0;

  return (
    <div className="space-y-4 pb-8 animate-fade-in">
      {/* Slim Calendar Toolbar (Matching Reference Calendar Header Layout) */}
      <div className="flex flex-wrap items-center justify-between gap-3 animate-card-in stagger-1">
        <div className="flex items-center gap-2.5">
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={handleNavigatePrev}
              className="p-1.5 rounded-lg hover:bg-surface border border-transparent hover:border-line text-ink-muted transition-colors press-fx"
              aria-label="Previous period"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <h2 className="text-base sm:text-lg font-extrabold text-ink tracking-tight min-w-[140px] text-center">
              {headerTitle}
            </h2>
            <button
              type="button"
              onClick={handleNavigateNext}
              className="p-1.5 rounded-lg hover:bg-surface border border-transparent hover:border-line text-ink-muted transition-colors press-fx"
              aria-label="Next period"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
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

        {/* Right Controls: Segmented View Switcher | Hub Filter | Unscheduled | Refresh */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center bg-surface p-1 rounded-xl border border-line shadow-2xs">
            {(['month', 'week', 'agenda'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => {
                  setViewMode(mode);
                  setActivePopoverItem(null);
                }}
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
            onChange={(e) => {
              setHubFilter(e.target.value);
              setActivePopoverItem(null);
            }}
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
            onClick={() => setIncludeUndatedCalendar(!includeUndatedCalendar)}
            className={`px-3 py-1.5 rounded-xl border text-xs font-bold transition-colors press-fx inline-flex items-center gap-1.5 ${
              includeUndatedCalendar
                ? 'bg-orange-500 border-orange-500 text-white shadow-2xs'
                : 'bg-surface border-line text-ink hover:bg-canvas'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>
              {includeUndatedCalendar ? 'Hide Unscheduled' : `Unscheduled (${undatedCount})`}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              fetchCalendarApi(activeRange.dateFrom, activeRange.dateTo, includeUndatedCalendar);
              fetchRescheduleRequestsApi();
            }}
            className="p-2 rounded-xl bg-surface hover:bg-canvas border border-line text-ink-muted press-fx transition-colors shadow-2xs"
            aria-label="Refresh calendar"
            title="Refresh calendar"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoadingCalendar ? 'animate-spin text-orange-500' : ''}`} />
          </button>
        </div>
      </div>

      {/* Undated Work Notice Banner */}
      {calendarData && calendarData.undated_count > 0 && (
        <div className="bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 rounded-2xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 animate-fade-in">
          <div className="flex items-center gap-2 text-xs text-amber-900 dark:text-amber-300">
            <Clock className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              <strong>{calendarData.undated_count}</strong> active assigned ticket(s) have no scheduled date yet.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setIncludeUndatedCalendar(!includeUndatedCalendar)}
            className="px-3 py-1 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold press-fx transition-colors"
          >
            {includeUndatedCalendar ? 'Hide Unscheduled' : 'Show Unscheduled'}
          </button>
        </div>
      )}

      {calendarError && (
        <div
          role="alert"
          className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex items-center gap-2 text-xs text-rose-700"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{calendarError}</span>
        </div>
      )}

      {/* 2-Zone Bento Layout: 8-Col Calendar Grid/Week/Agenda | 4-Col Reschedule & Team Coverage Rail */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* LEFT MAIN CALENDAR CANVAS (8 Columns) */}
        <div className="xl:col-span-8 space-y-4">
          {viewMode === 'month' && (
            <div className="bg-surface border border-line rounded-2xl shadow-card overflow-visible animate-card-in stagger-2">
              {/* 7-Column Calendar Cells */}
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
                    {monthGrid.days.map((cell, cellIdx) => {
                      const dayItems = assignmentsByDate.get(cell.iso) || [];
                      const isToday = cell.iso === todayIso;
                      const flipLeft = cellIdx % 7 >= 4;
                      return (
                        <div
                          key={cell.iso}
                          className={`min-h-[112px] p-2 flex flex-col gap-1.5 relative ${
                            cell.inMonth ? 'bg-surface' : 'bg-canvas/40'
                          }`}
                        >
                          <div className="flex items-center justify-between">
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
                            {dayItems.length > 0 && (
                              <span className="text-[10px] font-bold text-ink-faint tabular-nums">
                                {dayItems.length}
                              </span>
                            )}
                          </div>

                          <div className="space-y-1">
                            {dayItems.map((item) => {
                              const isOwner = currentUser?.id === item.assignee_id;
                              const canReschedule =
                                isOwner && item.status !== 'RESL' && item.status !== 'CLSD';
                              const isPopoverOpen = activePopoverItem?.ticket_id === item.ticket_id;

                              return (
                                <div
                                  key={item.ticket_id}
                                  ref={isPopoverOpen ? popoverContainerRef : undefined}
                                  className="relative"
                                >
                                  <div
                                    className={`px-2 py-1.5 rounded-lg border text-[11px] leading-tight transition-all duration-150 space-y-0.5 ${getChipStyle(
                                      item.status
                                    )} ${isPopoverOpen ? 'ring-2 ring-orange-400' : ''}`}
                                  >
                                    <div className="flex items-center justify-between gap-1">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setActivePopoverItem(isPopoverOpen ? null : item)
                                        }
                                        className="font-mono font-bold truncate text-left flex-1 hover:underline focus:outline-none"
                                      >
                                        {item.ticket_code}
                                      </button>
                                      {canReschedule && (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            handleOpenReschedule(item);
                                          }}
                                          aria-label={isLead ? 'Move Schedule' : 'Request Reschedule'}
                                          title={isLead ? 'Move Schedule' : 'Request Reschedule'}
                                          className="p-0.5 rounded hover:bg-black/10 shrink-0"
                                        >
                                          <CalendarClock className="w-3 h-3" />
                                        </button>
                                      )}
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setActivePopoverItem(isPopoverOpen ? null : item)
                                      }
                                      className="w-full text-left focus:outline-none space-y-0.5"
                                    >
                                      <p className="text-[10px] font-medium truncate">
                                        {item.location_name || item.assignee_name}
                                      </p>
                                      {item.pending_proposed_date && (
                                        <p className="text-[9px] font-bold text-amber-800 dark:text-amber-200 truncate">
                                          Pending move to {item.pending_proposed_date}
                                        </p>
                                      )}
                                    </button>
                                  </div>

                                  {/* Floating Assignment Detail Popover (Matching Reference Mockup) */}
                                  {isPopoverOpen && (
                                    <div
                                      className={`absolute ${
                                        flipLeft
                                          ? 'right-0 sm:left-auto sm:right-full sm:mr-2'
                                          : 'left-0 sm:left-full sm:ml-2'
                                      } top-0 z-40 w-72 bg-surface border border-line rounded-2xl shadow-2xl p-4 space-y-3 animate-fade-in`}
                                    >
                                      <div className="flex items-start justify-between gap-2">
                                        <div className="min-w-0">
                                          <h4 className="text-xs font-extrabold text-ink truncate">
                                            {item.ticket_code} • {item.location_name || 'Assigned Repair'}
                                          </h4>
                                          <p className="text-[11px] text-ink-subtle mt-0.5 flex items-center gap-1.5">
                                            <span className="font-semibold text-emerald-600">
                                              ● {item.pending_proposed_date ? 'Reschedule Pending' : item.status}
                                            </span>
                                            <span>•</span>
                                            <span>{item.scheduled_date || 'Unscheduled'}</span>
                                          </p>
                                        </div>
                                        <button
                                          type="button"
                                          onClick={() => setActivePopoverItem(null)}
                                          className="p-1 rounded-lg text-ink-faint hover:text-ink hover:bg-canvas"
                                          aria-label="Close popover"
                                        >
                                          <X className="w-3.5 h-3.5" />
                                        </button>
                                      </div>

                                      <div className="flex items-center gap-2 text-xs text-ink-muted py-1.5 px-2.5 rounded-xl bg-canvas border border-line">
                                        <Users className="w-3.5 h-3.5 text-orange-500 shrink-0" />
                                        <span className="truncate font-medium">
                                          Assigned: <strong className="text-ink">{item.assignee_name}</strong>
                                        </span>
                                      </div>

                                      <div className="flex flex-col gap-1.5">
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setActivePopoverItem(null);
                                            setSelectedTicketId(item.ticket_id);
                                          }}
                                          className="w-full py-1.5 px-3 rounded-xl bg-surface hover:bg-orange-50 border border-orange-400 text-orange-600 text-xs font-bold inline-flex items-center justify-center gap-1 transition-colors press-fx"
                                        >
                                          <span>Open Ticket</span>
                                          <ArrowRight className="w-3.5 h-3.5" />
                                        </button>
                                        {canReschedule && (
                                          <button
                                            type="button"
                                            onClick={() => handleOpenReschedule(item)}
                                            className="w-full py-1.5 px-3 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold inline-flex items-center justify-center gap-1 transition-colors press-fx"
                                          >
                                            <CalendarClock className="w-3.5 h-3.5" />
                                            <span>{isLead ? 'Move Schedule' : 'Reschedule Date'}</span>
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}

          {viewMode === 'week' && (
            <div className="bg-surface border border-line rounded-2xl shadow-card overflow-hidden animate-card-in stagger-2">
              <div className="grid grid-cols-1 md:grid-cols-7 divide-y md:divide-y-0 md:divide-x divide-line-subtle">
                {weekGrid.days.map((col) => {
                  const items = assignmentsByDate.get(col.iso) || [];
                  const isToday = col.iso === todayIso;
                  return (
                    <div key={col.iso} className="min-h-[320px] flex flex-col">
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
                      <div className="p-2 space-y-2 flex-1">
                        {items.length === 0 ? (
                          <p className="text-[11px] text-ink-faint text-center py-6">No tasks</p>
                        ) : (
                          items.map((item) => {
                            const isOwner = currentUser?.id === item.assignee_id;
                            const canReschedule =
                              isOwner && item.status !== 'RESL' && item.status !== 'CLSD';
                            return (
                              <div
                                key={item.ticket_id}
                                className={`p-2 rounded-xl border text-[11px] space-y-1 transition-all ${getChipStyle(
                                  item.status
                                )}`}
                              >
                                <button
                                  type="button"
                                  onClick={() => setSelectedTicketId(item.ticket_id)}
                                  className="w-full text-left space-y-1 focus:outline-none"
                                >
                                  <div className="font-mono font-bold">{item.ticket_code}</div>
                                  <div className="font-semibold truncate">{item.assignee_name}</div>
                                  {item.location_name && (
                                    <div className="text-[10px] opacity-80 truncate">{item.location_name}</div>
                                  )}
                                  {item.pending_proposed_date && (
                                    <div className="text-[9px] font-bold text-amber-800">
                                      Pending move to {item.pending_proposed_date}
                                    </div>
                                  )}
                                </button>
                                {canReschedule && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleOpenReschedule(item);
                                    }}
                                    className="w-full mt-1 py-1 px-2 rounded-lg bg-surface text-ink border border-line text-[10px] font-bold hover:border-orange-400"
                                  >
                                    {isLead ? 'Move Schedule' : 'Request Reschedule'}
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
            <div className="bg-surface border border-line rounded-2xl p-5 shadow-card space-y-4 animate-card-in stagger-2">
              <div className="flex items-center justify-between pb-2 border-b border-line-subtle">
                <div className="flex items-center gap-2">
                  <CalendarIcon className="w-4 h-4 text-orange-500" />
                  <h3 className="text-sm font-bold text-ink">Agenda Timeline ({filteredAssignments.length})</h3>
                </div>
              </div>
              {agendaGroups.length === 0 ? (
                <p className="text-xs text-ink-subtle py-8 text-center">
                  No scheduled assignments found in this date range.
                </p>
              ) : (
                agendaGroups.map(([dateKey, items]) => (
                  <div key={dateKey} className="space-y-2">
                    <span className="inline-block px-2.5 py-1 rounded-lg bg-canvas border border-line text-xs font-mono font-bold text-ink">
                      {dateKey === 'UNSCHEDULED' ? 'Unscheduled' : dateKey}
                    </span>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {items.map((item) => {
                        const isOwner = currentUser?.id === item.assignee_id;
                        const canReschedule =
                          isOwner && item.status !== 'RESL' && item.status !== 'CLSD';
                        return (
                          <div
                            key={item.ticket_id}
                            className="p-3.5 rounded-xl bg-canvas/60 border border-line flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-xs font-bold text-ink">
                                  {item.ticket_code}
                                </span>
                                <span className="px-2 py-0.5 rounded-full bg-surface border border-line text-[10px] font-bold text-ink-muted">
                                  {item.status}
                                </span>
                              </div>
                              <p className="text-xs font-semibold text-ink truncate">
                                {item.assignee_name}
                                {item.location_name ? ` • ${item.location_name}` : ''}
                              </p>
                              {item.pending_proposed_date && (
                                <p className="text-[11px] font-semibold text-amber-700">
                                  Pending move to {item.pending_proposed_date}
                                </p>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => setSelectedTicketId(item.ticket_id)}
                                className="px-2.5 py-1.5 rounded-xl bg-surface border border-line text-xs font-bold text-ink hover:border-orange-400"
                              >
                                Open
                              </button>
                              {canReschedule && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenReschedule(item)}
                                  className="px-2.5 py-1.5 rounded-xl bg-orange-500 text-white text-xs font-bold hover:bg-orange-600"
                                >
                                  {isLead ? 'Move Schedule' : 'Request Reschedule'}
                                </button>
                              )}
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

        {/* RIGHT RAIL (4 Columns): Upcoming & Reschedule Approvals + Hub Coverage Today */}
        <div className="xl:col-span-4 space-y-4">
          {/* 1. Reschedule Requests & Upcoming Changes */}
          <div className="bg-surface border border-line rounded-2xl p-5 shadow-card space-y-3.5 animate-card-in stagger-3">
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
                  const dateLabel = req.proposed_date ? new Date(req.proposed_date + 'T00:00:00') : null;
                  const monthTag = dateLabel && !isNaN(dateLabel.getTime())
                    ? dateLabel.toLocaleDateString('en-US', { month: 'short' })
                    : 'TBD';
                  const dayTag = dateLabel && !isNaN(dateLabel.getTime())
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
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-mono text-xs font-bold text-ink">
                                {req.ticket_code}
                              </span>
                            </div>
                            <p className="text-[11px] text-ink-subtle truncate mt-0.5">
                              {req.requester_name} • {req.original_date || 'Unscheduled'} →{' '}
                              <strong className="text-ink">{req.proposed_date}</strong>
                            </p>
                          </div>
                        </div>

                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold capitalize shrink-0 ${
                            req.status === 'approved'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : req.status === 'rejected'
                              ? 'bg-rose-50 text-rose-700 border border-rose-200'
                              : 'bg-amber-50 text-amber-800 border border-amber-200'
                          }`}
                        >
                          {req.status}
                        </span>
                      </div>

                      {req.reason && (
                        <p className="text-[11px] text-ink-muted italic pl-12 line-clamp-2">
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
                              setDecisionNotes((prev) => ({ ...prev, [req.id]: e.target.value }))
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

          {/* 2. Hub Coverage & Team Availability Today */}
          <div className="bg-surface border border-line rounded-2xl p-5 shadow-card space-y-3 animate-card-in stagger-4">
            <div className="flex items-center justify-between pb-2 border-b border-line-subtle">
              <h3 className="text-sm font-bold text-ink">Hub Coverage Today</h3>
              <span className="text-[11px] font-semibold text-emerald-700 tabular-nums">
                {availableStaffCount}/{staffList.length} Available
              </span>
            </div>

            {staffList.length === 0 ? (
              <p className="text-xs text-ink-subtle py-2">No staff roster data available.</p>
            ) : (
              <div className="space-y-2.5">
                {staffList.map((member) => {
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

      {/* FULL-WIDTH LOWER ROW: Unscheduled Backlog extending all the way across */}
      {viewMode !== 'agenda' && unscheduledAssignments.length > 0 && (
        <div className="bg-surface border border-line rounded-2xl p-5 shadow-card space-y-3.5 animate-card-in stagger-4">
          <div className="flex items-center justify-between pb-2 border-b border-line-subtle">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-amber-600" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-ink">
                Unscheduled Backlog ({unscheduledAssignments.length})
              </h3>
            </div>
            <span className="text-[11px] font-medium text-ink-subtle">
              Click any ticket to inspect or schedule a service date
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
            {unscheduledAssignments.map((item) => {
              const isOwner = currentUser?.id === item.assignee_id;
              const canReschedule =
                isOwner && item.status !== 'RESL' && item.status !== 'CLSD';
              return (
                <div
                  key={item.ticket_id}
                  className="p-3.5 rounded-xl bg-canvas/70 hover:bg-orange-50/40 dark:hover:bg-zinc-800/60 border border-line hover:border-orange-300 flex flex-col justify-between gap-2.5 group card-hover-lift transition-all"
                >
                  <button
                    type="button"
                    onClick={() => setSelectedTicketId(item.ticket_id)}
                    className="w-full text-left space-y-1.5 focus:outline-none"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-lg bg-surface border border-line text-ink group-hover:bg-orange-500 group-hover:text-white group-hover:border-orange-500 transition-colors">
                        {item.ticket_code}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-surface border border-line text-[10px] font-bold text-ink-muted">
                        {item.status}
                      </span>
                    </div>
                    <p className="text-xs font-bold text-ink truncate">{item.assignee_name}</p>
                    {item.location_name && (
                      <p className="text-[11px] text-ink-subtle flex items-center gap-1 truncate">
                        <MapPin className="w-3 h-3 text-orange-500 shrink-0" />
                        <span>{item.location_name}</span>
                      </p>
                    )}
                  </button>
                  {canReschedule && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleOpenReschedule(item);
                      }}
                      className="w-full py-1.5 px-2.5 rounded-xl bg-surface hover:bg-orange-500 hover:text-white hover:border-orange-500 border border-line text-[11px] font-bold text-ink transition-colors press-fx"
                    >
                      {isLead ? 'Move Schedule' : 'Request Reschedule'}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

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
                    {isLead ? 'Move Schedule' : 'Request Reschedule'} — {selectedAssignment.ticket_code}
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
                    <span>{isLead ? 'Confirm Move' : 'Submit Request'}</span>
                  </button>
                </div>
              </div>
            </form>
          </div>,
          document.body
        )}
    </div>
  );
};
