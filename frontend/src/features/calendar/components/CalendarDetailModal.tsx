import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Briefcase,
  Building2,
  Calendar as CalendarIcon,
  CalendarClock,
  Clock,
  Edit3,
  ExternalLink,
  Loader2,
  MapPin,
  ShieldCheck,
  Tag,
  Trash2,
  User,
  Wrench,
  X,
} from 'lucide-react';
import { ticketsApi, type StaffTicketResponse } from '../../../api/client';
import { StaffAvatar } from '../../../components/common/StaffAvatar';
import { StatusBadge } from '../../../components/common/StatusBadge';
import { getAvailabilityMeta } from '../../../utils/availability';
import { formatDurationHMS } from '../../../utils/timeFormat';
import type { BranchScheduleItem, CalendarAssignmentItem } from '../../../types/calendar';
import type { TicketStatus } from '../../../types/ticket';

export interface UnifiedCalendarEntry {
  key: string;
  technicianId: string;
  technicianName: string;
  technicianAvatar?: string | null;
  technicianStaffTitle?: string | null;
  technicianAvailability?: BranchScheduleItem['technician_availability_status'];
  locationName: string | null;
  scheduledDate: string | null;
  status: string;
  ticketId?: string | null;
  ticketCode?: string | null;
  visitType?: string | null;
  schedule?: BranchScheduleItem | null;
  assignment?: CalendarAssignmentItem | null;
}

export interface CalendarDetailModalProps {
  entry: UnifiedCalendarEntry | null;
  currentUserId?: string | null;
  currentUserRole?: string | null;
  isLead: boolean;
  isMutatingSchedule: boolean;
  onClose: () => void;
  onOpenTicketDrawer: (ticketId: string) => void;
  onOpenWorkbench?: (ticketId: string) => void;
  onRescheduleAssignment: (assignment: CalendarAssignmentItem) => void;
  onEditSchedule: (schedule: BranchScheduleItem) => void;
  onDeleteSchedule: (schedule: BranchScheduleItem) => void;
  onMarkVisited?: (entry: UnifiedCalendarEntry) => Promise<void> | void;
}

const MANILA_TZ = 'Asia/Manila';

function formatManilaDate(value?: string | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const [y, m, d] = trimmed.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
    return new Intl.DateTimeFormat('en-US', {
      timeZone: MANILA_TZ,
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(dt);
  }
  const dt = new Date(trimmed);
  if (Number.isNaN(dt.getTime())) return trimmed;
  return new Intl.DateTimeFormat('en-US', {
    timeZone: MANILA_TZ,
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(dt);
}

function formatManilaDateTime(
  isoValue?: string | null,
  fallbackDate?: string | null,
  fallbackTime?: string | null
): string | null {
  if (isoValue) {
    const dt = new Date(isoValue);
    if (!Number.isNaN(dt.getTime())) {
      return new Intl.DateTimeFormat('en-US', {
        timeZone: MANILA_TZ,
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: true,
      }).format(dt);
    }
  }
  const datePart = formatManilaDate(fallbackDate);
  if (datePart && fallbackTime) return `${datePart}, ${fallbackTime}`;
  return datePart || fallbackTime || null;
}

export const CalendarDetailModal: React.FC<CalendarDetailModalProps> = ({
  entry,
  currentUserId,
  currentUserRole,
  isLead,
  isMutatingSchedule,
  onClose,
  onOpenTicketDrawer,
  onOpenWorkbench,
  onRescheduleAssignment,
  onEditSchedule,
  onDeleteSchedule,
  onMarkVisited,
}) => {
  const [isMarkingVisited, setIsMarkingVisited] = useState(false);
  const [ticketDetail, setTicketDetail] = useState<StaffTicketResponse | null>(null);
  const [isLoadingTicket, setIsLoadingTicket] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const ticketId = entry?.ticketId || entry?.assignment?.ticket_id || entry?.schedule?.ticket_id || null;

  useEffect(() => {
    if (!entry || !ticketId) {
      setTicketDetail(null);
      setIsLoadingTicket(false);
      return;
    }
    const isOwner = Boolean(currentUserId && currentUserId === entry.technicianId);
    // Interns can only inspect their own tickets via GET /tickets/{id}
    if (currentUserRole === 'intern' && !isOwner) {
      setTicketDetail(null);
      setIsLoadingTicket(false);
      return;
    }
    let cancelled = false;
    setIsLoadingTicket(true);
    setTicketDetail(null);
    ticketsApi
      .getTicket(ticketId)
      .then((res) => {
        if (!cancelled) setTicketDetail(res);
      })
      .catch(() => {
        if (!cancelled) setTicketDetail(null);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingTicket(false);
      });
    return () => {
      cancelled = true;
    };
  }, [entry?.key, ticketId, currentUserId, currentUserRole]);

  useEffect(() => {
    setConfirmDelete(false);
  }, [entry?.key]);

  useEffect(() => {
    if (!entry) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isMutatingSchedule) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [entry, isMutatingSchedule, onClose]);

  if (!entry || typeof document === 'undefined') return null;

  const sched = entry.schedule;
  const assign = entry.assignment;
  const availMeta = getAvailabilityMeta(entry.technicianAvailability || 'available');
  const displayStatus = (ticketDetail?.status || assign?.status || sched?.status || entry.status) as string;
  const isTicketStatus = ['OPEN', 'PROG', 'RESL', 'CLSD'].includes(displayStatus);
  const isDone = displayStatus === 'CLSD' || displayStatus === 'RESL' || displayStatus === 'completed';
  const visitCompletedIso = ticketDetail?.visit_completed_at || assign?.visit_completed_at || null;
  const isVisited = Boolean(visitCompletedIso);
  const manilaDateFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: MANILA_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const todayManilaIso = manilaDateFmt.format(new Date());
  const visitedDateManila =
    visitCompletedIso && !Number.isNaN(new Date(visitCompletedIso).getTime())
      ? manilaDateFmt.format(new Date(visitCompletedIso))
      : null;
  const isStartedEarly = Boolean(
    visitedDateManila && entry.scheduledDate && visitedDateManila < entry.scheduledDate
  );
  const isMissed = Boolean(!isDone && !isVisited && entry.scheduledDate && entry.scheduledDate < todayManilaIso);
  const isOwner = Boolean(currentUserId && currentUserId === entry.technicianId);
  const canMarkVisited = Boolean(
    onMarkVisited &&
      (isOwner || isLead) &&
      !isDone &&
      !isVisited &&
      entry.scheduledDate &&
      (assign || sched?.status === 'scheduled')
  );
  const canRescheduleTicket = Boolean(
    assign && (isOwner || isLead) && assign.status !== 'RESL' && assign.status !== 'CLSD'
  );

  const reasonText =
    ticketDetail?.description ||
    sched?.notes ||
    null;

  const diagnosisText = ticketDetail?.diagnosis || null;
  const resolutionText = ticketDetail?.resolution_notes || null;

  const displayTask =
    assign?.task_name ||
    sched?.task_name ||
    sched?.visit_type ||
    ticketDetail?.task_code ||
    assign?.task_code ||
    'Scheduled Branch Work';

  const displayMode = ticketDetail?.mode || assign?.mode || sched?.mode || null;
  const displayDuration =
    ticketDetail?.duration != null
      ? Number(ticketDetail.duration)
      : assign?.duration ?? null;
  const displayDateStarted = ticketDetail?.date_started || assign?.date_started || null;
  const displayDateFinished = ticketDetail?.date_finished || assign?.date_finished || null;
  const claimedDisplay = formatManilaDate(
    ticketDetail?.claimed_at ||
      (displayStatus !== 'OPEN' ? ticketDetail?.started_at || assign?.date_started : null)
  );
  const startedDisplay = formatManilaDateTime(
    ticketDetail?.started_at,
    displayDateStarted,
    ticketDetail?.time_started
  );
  const finishedDisplay = formatManilaDateTime(
    ticketDetail?.resolved_at,
    displayDateFinished,
    ticketDetail?.time_finished
  );
  const closedDisplay = formatManilaDateTime(
    ticketDetail?.closed_at || ticketDetail?.user_confirmed_at || ticketDetail?.auto_closed_at
  );
  const showWorkTimeline = Boolean(
    ticketId || claimedDisplay || startedDisplay || finishedDisplay || closedDisplay || displayDuration != null
  );

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs animate-fade-in overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Scheduled technician work details"
    >
      <div
        className="fixed inset-0"
        onClick={() => !isMutatingSchedule && onClose()}
        aria-hidden="true"
      />
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative z-10 w-full max-w-lg max-h-[90vh] flex flex-col bg-surface border border-line rounded-3xl shadow-2xl overflow-hidden my-auto animate-scale-up"
      >
        {/* Header with Technician Profile Picture */}
        <div className="px-6 py-4 bg-canvas border-b border-line flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="relative shrink-0">
              <StaffAvatar
                name={entry.technicianName}
                avatarUrl={entry.technicianAvatar}
                size="lg"
                className="ring-2 ring-surface shadow-sm"
              />
              <span
                className={`w-3 h-3 rounded-full border-2 border-canvas absolute bottom-0 right-0 ${availMeta.dotClass}`}
                title={availMeta.label}
              />
            </div>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <h3 className="text-sm font-extrabold text-ink truncate">
                  {entry.technicianName}
                </h3>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${availMeta.badgeClass}`}>
                  {availMeta.label}
                </span>
              </div>
              <p className="text-[11px] text-ink-subtle truncate">
                {entry.technicianStaffTitle || 'IT Specialist'}
                {entry.ticketCode ? ` • ${entry.ticketCode}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isTicketStatus ? (
              <StatusBadge status={displayStatus as TicketStatus} size="sm" />
            ) : (
              <span
                className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold capitalize border ${
                  displayStatus === 'completed'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-sky-50 text-sky-700 border-sky-200'
                }`}
              >
                {displayStatus}
              </span>
            )}
            <button
              type="button"
              disabled={isMutatingSchedule}
              onClick={onClose}
              className="p-1.5 rounded-xl text-ink-faint hover:text-ink hover:bg-line-subtle transition-colors"
              aria-label="Close detail modal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Details Body */}
        <div className="p-6 overflow-y-auto min-h-0 flex-1 space-y-4 text-xs">
          {/* Primary Task & Mode Banner */}
          <div className="p-4 rounded-2xl bg-canvas border border-line flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-orange-500/10 text-orange-600 flex items-center justify-center shrink-0">
                <Briefcase className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <span className="text-[10px] font-bold uppercase tracking-wider text-ink-faint block">
                  {sched?.visit_type ? `${sched.visit_type} • Task` : 'Assigned Task / Issue'}
                </span>
                <p className="text-sm font-bold text-ink truncate">{displayTask}</p>
              </div>
            </div>
            {displayMode && (
              <span className="px-2.5 py-1 rounded-xl bg-surface border border-line font-mono text-[11px] font-bold text-ink">
                {displayMode === 'SITE' ? 'On-Site (SITE)' : 'Remote (REM)'}
              </span>
            )}
          </div>

          {/* Metadata Bento Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3 rounded-2xl bg-canvas border border-line space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-ink-faint flex items-center gap-1">
                <MapPin className="w-3 h-3 text-orange-500" />
                Branch / Site Location
              </span>
              <p className="font-bold text-ink">{entry.locationName || 'Assigned Branch'}</p>
              {(assign?.department_name || assign?.company_name) && (
                <p className="text-[11px] text-ink-subtle truncate">
                  {[assign?.company_name, assign?.department_name].filter(Boolean).join(' • ')}
                </p>
              )}
            </div>

            <div className="p-3 rounded-2xl bg-canvas border border-line space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-ink-faint flex items-center gap-1">
                <CalendarIcon className="w-3 h-3 text-orange-500" />
                Visit / Schedule Date
              </span>
              <div className="flex items-center gap-2 flex-wrap">
                <p className="font-bold font-mono text-ink">
                  {entry.scheduledDate || 'Unscheduled'}
                </p>
                {isVisited && !isDone && (
                  <span className="px-2 py-0.5 rounded-full bg-teal-100 dark:bg-teal-950/60 border border-teal-300 dark:border-teal-700 text-[10px] font-bold text-teal-800 dark:text-teal-200">
                    Site Visited (Ongoing)
                  </span>
                )}
                {isMissed && (
                  <span className="px-2 py-0.5 rounded-full bg-yellow-100 dark:bg-yellow-950/60 border border-yellow-300 dark:border-yellow-700 text-[10px] font-bold text-yellow-800 dark:text-yellow-300">
                    Missed Date
                  </span>
                )}
              </div>
              {isStartedEarly && visitedDateManila && (
                <p className="text-[11px] font-semibold text-teal-700 dark:text-teal-300">
                  Started early: {visitedDateManila}
                </p>
              )}
              {assign?.pending_proposed_date && (
                <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                  Pending move → {assign.pending_proposed_date}
                </p>
              )}
            </div>

            {(ticketDetail?.requester_name || assign?.requestor_name) && (
              <div className="p-3 rounded-2xl bg-canvas border border-line space-y-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-ink-faint flex items-center gap-1">
                  <User className="w-3 h-3 text-orange-500" />
                  Requestor
                </span>
                <p className="font-bold text-ink">
                  {ticketDetail?.requester_name || assign?.requestor_name}
                </p>
                {ticketDetail?.reporter_name && (
                  <p className="text-[11px] text-ink-subtle">
                    Reported by: {ticketDetail.reporter_name}
                  </p>
                )}
              </div>
            )}

            {showWorkTimeline && (
              <div className="sm:col-span-2 p-3.5 rounded-2xl bg-canvas border border-line space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-ink-faint flex items-center gap-1">
                    <Clock className="w-3 h-3 text-orange-500" />
                    Logged Work &amp; Precise Timeline (PHT)
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-surface border border-line text-[10px] font-bold text-ink tabular-nums">
                    {displayDuration != null ? `${formatDurationHMS(Number(displayDuration))} logged` : 'Timing Log'}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                  <div className="px-2.5 py-2 rounded-xl bg-surface border border-line/70 flex flex-col gap-0.5">
                    <span className="text-[10px] font-semibold text-ink-faint uppercase tracking-wide">
                      Date Claimed
                    </span>
                    <span className="font-mono font-bold text-ink tabular-nums">
                      {claimedDisplay || 'Not yet claimed'}
                    </span>
                  </div>
                  <div className="px-2.5 py-2 rounded-xl bg-surface border border-line/70 flex flex-col gap-0.5">
                    <span className="text-[10px] font-semibold text-ink-faint uppercase tracking-wide">
                      Started (Date &amp; Time)
                    </span>
                    <span className="font-mono font-bold text-ink tabular-nums">
                      {startedDisplay || 'Not yet started'}
                    </span>
                  </div>
                  <div className="px-2.5 py-2 rounded-xl bg-surface border border-line/70 flex flex-col gap-0.5">
                    <span className="text-[10px] font-semibold text-ink-faint uppercase tracking-wide">
                      Finished (Date &amp; Time)
                    </span>
                    <span className="font-mono font-bold text-ink tabular-nums">
                      {finishedDisplay || 'Not finished yet'}
                    </span>
                  </div>
                  <div className="px-2.5 py-2 rounded-xl bg-surface border border-line/70 flex flex-col gap-0.5">
                    <span className="text-[10px] font-semibold text-ink-faint uppercase tracking-wide">
                      Closed (Date &amp; Time)
                    </span>
                    <span className="font-mono font-bold text-ink tabular-nums">
                      {closedDisplay || (displayStatus === 'RESL' ? 'Awaiting confirmation' : 'Not closed yet')}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Complete Technical / Visit Reason & Completion Details */}
          {isLoadingTicket ? (
            <div className="p-5 rounded-2xl bg-canvas border border-line flex items-center justify-center gap-2 text-ink-subtle font-mono">
              <Loader2 className="w-4 h-4 animate-spin text-orange-500" />
              <span>Loading complete visit &amp; ticket details...</span>
            </div>
          ) : (
            <div className="space-y-3">
              {reasonText && (
                <div className="p-3.5 rounded-2xl bg-canvas border border-line space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-ink-faint flex items-center gap-1">
                    <Tag className="w-3 h-3 text-orange-500" />
                    Reason for Visit &amp; Scope
                  </span>
                  <p className="text-ink leading-relaxed whitespace-pre-wrap">{reasonText}</p>
                </div>
              )}

              {diagnosisText && (
                <div className="p-3.5 rounded-2xl bg-canvas border border-line space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-ink-faint flex items-center gap-1">
                    <Wrench className="w-3 h-3 text-orange-500" />
                    Technician Diagnosis &amp; Findings
                  </span>
                  <p className="text-ink leading-relaxed whitespace-pre-wrap">{diagnosisText}</p>
                </div>
              )}

              {(resolutionText || isDone) && (
                <div className="p-3.5 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300 flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                    {isDone ? 'Task Completion Summary' : 'Resolution Notes'}
                  </span>
                  <p className="text-emerald-950 dark:text-emerald-100 leading-relaxed whitespace-pre-wrap">
                    {resolutionText ||
                      (displayStatus === 'CLSD'
                        ? 'Task closed and verified.'
                        : displayStatus === 'RESL'
                          ? 'Marked resolved and awaiting requester sign-off.'
                          : 'Branch visit marked completed.')}
                  </p>
                  {ticketDetail?.confirmed_by_name && (
                    <p className="text-[11px] text-emerald-800 dark:text-emerald-300 font-medium pt-0.5">
                      Confirmed by: <strong>{ticketDetail.confirmed_by_name}</strong>
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {sched?.created_by_name && (
            <p className="text-[11px] text-ink-faint flex items-center gap-1">
              <Building2 className="w-3 h-3" />
              <span>
                Scheduled by <strong className="text-ink-subtle">{sched.created_by_name}</strong>
              </span>
            </p>
          )}
        </div>

        {/* Footer Action Bar */}
        <div className="px-5 py-3 bg-canvas border-t border-line flex flex-wrap items-center justify-between gap-2 shrink-0 text-[11px]">
          <div className="flex flex-wrap items-center gap-1.5">
            {sched && isLead && !confirmDelete && (
              <button
                type="button"
                disabled={isMutatingSchedule}
                onClick={() => setConfirmDelete(true)}
                className="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 font-semibold inline-flex items-center gap-1 transition-colors disabled:opacity-50"
              >
                <Trash2 className="w-3 h-3" />
                <span>Remove</span>
              </button>
            )}
            {sched && isLead && confirmDelete && (
              <div className="inline-flex items-center gap-1.5 bg-rose-50 border border-rose-200 rounded-lg px-2 py-1">
                <span className="text-rose-800 font-semibold">Remove visit?</span>
                <button
                  type="button"
                  disabled={isMutatingSchedule}
                  onClick={() => {
                    setConfirmDelete(false);
                    onDeleteSchedule(sched);
                  }}
                  className="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-700 text-white font-bold transition-colors disabled:opacity-50"
                >
                  Confirm Remove
                </button>
                <button
                  type="button"
                  disabled={isMutatingSchedule}
                  onClick={() => setConfirmDelete(false)}
                  className="px-2 py-0.5 rounded bg-white hover:bg-zinc-100 border border-line text-ink font-semibold transition-colors disabled:opacity-50"
                >
                  Cancel
                </button>
              </div>
            )}
            {sched && isLead && (
              <button
                type="button"
                disabled={isMutatingSchedule}
                onClick={() => onEditSchedule(sched)}
                className="px-2.5 py-1.5 rounded-lg bg-surface hover:bg-line-subtle border border-line text-ink font-semibold inline-flex items-center gap-1 transition-colors disabled:opacity-50"
              >
                <Edit3 className="w-3 h-3" />
                <span>Edit</span>
              </button>
            )}
            {canMarkVisited && (
              <button
                type="button"
                disabled={isMarkingVisited || isMutatingSchedule}
                onClick={async () => {
                  if (!onMarkVisited) return;
                  setIsMarkingVisited(true);
                  try {
                    await onMarkVisited(entry);
                  } finally {
                    setIsMarkingVisited(false);
                  }
                }}
                className="px-2.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-bold inline-flex items-center gap-1 transition-colors disabled:opacity-50"
              >
                <ShieldCheck className="w-3 h-3" />
                <span>{isMarkingVisited ? 'Saving...' : 'Mark Site Visited'}</span>
              </button>
            )}
            {canRescheduleTicket && assign && (
              <button
                type="button"
                onClick={() => onRescheduleAssignment(assign)}
                className="px-2.5 py-1.5 rounded-lg bg-surface hover:bg-orange-50 border border-line hover:border-orange-300 text-ink font-semibold inline-flex items-center gap-1 transition-colors"
              >
                <CalendarClock className="w-3 h-3 text-orange-500" />
                <span>{isLead ? 'Reschedule' : 'Request Reschedule'}</span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {ticketId && onOpenWorkbench && displayStatus === 'PROG' && (isOwner || isLead) && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenWorkbench(ticketId);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-surface hover:bg-orange-50 border border-orange-400 text-orange-600 font-semibold inline-flex items-center gap-1 transition-colors press-fx"
              >
                <Wrench className="w-3 h-3" />
                <span>Workbench</span>
              </button>
            )}

            {ticketId && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenTicketDrawer(ticketId);
                }}
                className="px-3 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-600 text-white font-semibold inline-flex items-center gap-1 shadow-xs transition-colors press-fx"
              >
                <span>Open Ticket</span>
                <ExternalLink className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
