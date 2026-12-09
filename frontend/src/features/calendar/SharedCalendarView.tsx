import React, { useEffect, useMemo, useState } from 'react';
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
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { getAvailabilityMeta } from '../../utils/availability';
import type { CalendarAssignmentItem, RescheduleStatus } from '../../types/calendar';

function getManilaDateIso(offsetDays = 0): string {
  const now = new Date();
  const manila = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Manila' }));
  manila.setDate(manila.getDate() + offsetDays);
  const y = manila.getFullYear();
  const m = String(manila.getMonth() + 1).padStart(2, '0');
  const d = String(manila.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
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

  const [dateFrom, setDateFrom] = useState<string>(() => getManilaDateIso(0));
  const [dateTo, setDateTo] = useState<string>(() => getManilaDateIso(6));
  const [reqFilter, setReqFilter] = useState<'ALL' | RescheduleStatus>('ALL');

  // Reschedule modal state
  const [selectedAssignment, setSelectedAssignment] = useState<CalendarAssignmentItem | null>(null);
  const [proposedDate, setProposedDate] = useState<string>('');
  const [rescheduleReason, setRescheduleReason] = useState<string>('');
  const [isSubmittingReschedule, setIsSubmittingReschedule] = useState(false);

  // Decision note state per request id
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});
  const [decidingId, setDecidingId] = useState<string | null>(null);

  const isLead = currentUser?.role === 'supervisor' || currentUser?.role === 'admin';

  useEffect(() => {
    fetchCalendarApi(dateFrom, dateTo, includeUndatedCalendar);
    fetchRescheduleRequestsApi();
  }, [dateFrom, dateTo, includeUndatedCalendar, fetchCalendarApi, fetchRescheduleRequestsApi]);

  const groupedAssignments = useMemo(() => {
    const groups = new Map<string, CalendarAssignmentItem[]>();
    for (const item of calendarData?.assignments || []) {
      const key = item.scheduled_date || 'UNSCHEDULED';
      const list = groups.get(key) || [];
      list.push(item);
      groups.set(key, list);
    }
    return Array.from(groups.entries()).sort(([a], [b]) => {
      if (a === 'UNSCHEDULED') return 1;
      if (b === 'UNSCHEDULED') return -1;
      return a.localeCompare(b);
    });
  }, [calendarData?.assignments]);

  const filteredRequests = useMemo(() => {
    if (reqFilter === 'ALL') return rescheduleRequests;
    return rescheduleRequests.filter((r) => r.status === reqFilter);
  }, [rescheduleRequests, reqFilter]);

  const handleShiftRange = (days: number) => {
    setDateFrom((prev) => addDaysIso(prev, days));
    setDateTo((prev) => addDaysIso(prev, days));
  };

  const handleOpenReschedule = (item: CalendarAssignmentItem) => {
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
        { dateFrom, dateTo, includeUndated: includeUndatedCalendar }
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
        { dateFrom, dateTo, includeUndated: includeUndatedCalendar }
      );
    } finally {
      setDecidingId(null);
    }
  };

  return (
    <div className="space-y-4 pb-8 animate-fade-in">
      {/* Compact Weekly Range Toolbar (breadcrumb lives in TopHeader) */}
      <div className="bg-surface border border-line rounded-2xl p-3.5 shadow-card flex flex-wrap items-center justify-between gap-3 animate-card-in stagger-1">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleShiftRange(-7)}
            className="p-2 rounded-xl bg-canvas hover:bg-line-subtle border border-line text-ink-muted press-fx transition-colors"
            aria-label="Previous week"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => e.target.value && setDateFrom(e.target.value)}
            aria-label="Start date"
            className="px-2.5 py-1.5 rounded-xl bg-canvas border border-line text-xs font-semibold text-ink focus:outline-none focus:border-orange-500"
          />
          <span className="text-xs font-medium text-ink-subtle">to</span>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => e.target.value && setDateTo(e.target.value)}
            aria-label="End date"
            className="px-2.5 py-1.5 rounded-xl bg-canvas border border-line text-xs font-semibold text-ink focus:outline-none focus:border-orange-500"
          />
          <button
            type="button"
            onClick={() => handleShiftRange(7)}
            className="p-2 rounded-xl bg-canvas hover:bg-line-subtle border border-line text-ink-muted press-fx transition-colors"
            aria-label="Next week"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setDateFrom(getManilaDateIso(0));
              setDateTo(getManilaDateIso(6));
            }}
            className="px-3 py-1.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold shadow-2xs transition-colors press-fx"
          >
            Today
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIncludeUndatedCalendar(!includeUndatedCalendar)}
            className={`px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors press-fx ${
              includeUndatedCalendar
                ? 'bg-amber-50 border-amber-300 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                : 'bg-canvas border-line text-ink-subtle hover:text-ink'
            }`}
          >
            {includeUndatedCalendar ? 'Showing Unscheduled' : 'Include Unscheduled'}
          </button>
          <button
            type="button"
            onClick={() => {
              fetchCalendarApi(dateFrom, dateTo, includeUndatedCalendar);
              fetchRescheduleRequestsApi();
            }}
            className="p-2 rounded-xl bg-canvas hover:bg-line-subtle border border-line text-ink-muted press-fx transition-colors"
            aria-label="Refresh calendar"
          >
            <RefreshCw className={`w-4 h-4 ${isLoadingCalendar ? 'animate-spin text-orange-500' : ''}`} />
          </button>
        </div>
      </div>

      {/* Undated Work Notice */}
      {calendarData && calendarData.undated_count > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-amber-900">
            <Clock className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              <strong>{calendarData.undated_count}</strong> active assigned ticket(s) have no scheduled date yet.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setIncludeUndatedCalendar(!includeUndatedCalendar)}
            className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold press-fx"
          >
            {includeUndatedCalendar ? 'Hide Unscheduled' : 'Show Unscheduled'}
          </button>
        </div>
      )}

      {calendarError && (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex items-center gap-2 text-xs text-rose-700">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{calendarError}</span>
        </div>
      )}

      {/* Staff Availability Strip */}
      {calendarData && calendarData.staff.length > 0 && (
        <div className="bg-white border border-[#ECEEF2] rounded-2xl p-4 shadow-card space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-bold text-ink">
            <Users className="w-4 h-4 text-sky-500" />
            <span>Team Availability ({calendarData.staff.length})</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {calendarData.staff.map((member) => {
              const meta = getAvailabilityMeta(member.availability_status);
              return (
                <div
                  key={member.id}
                  className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#F8F9FA] border border-[#ECEEF2] text-xs"
                  title={member.availability_note || undefined}
                >
                  <span className="font-semibold text-ink">{member.full_name}</span>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${meta.badgeClass}`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} />
                    {meta.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Calendar Assignments */}
      <div className="bg-white border border-[#ECEEF2] rounded-3xl p-5 shadow-card space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-ink">Scheduled Assignments</h2>
          {isLoadingCalendar && <Loader2 className="w-4 h-4 text-orange-500 animate-spin" />}
        </div>

        {groupedAssignments.length === 0 ? (
          <p className="text-xs text-zinc-500 py-6 text-center">
            No scheduled assignments found in this date range.
          </p>
        ) : (
          <div className="space-y-4">
            {groupedAssignments.map(([dateKey, items]) => (
              <div key={dateKey} className="space-y-2">
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-1 rounded-lg bg-zinc-900 text-white text-xs font-bold font-mono">
                    {dateKey === 'UNSCHEDULED' ? 'Unscheduled' : dateKey}
                  </span>
                  <span className="text-[11px] text-zinc-400">{items.length} assignment(s)</span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {items.map((item) => {
                    const avail = getAvailabilityMeta(item.assignee_availability_status);
                    const isOwner = currentUser?.id === item.assignee_id;
                    const canReschedule =
                      isOwner && item.status !== 'RESL' && item.status !== 'CLSD';

                    return (
                      <div
                        key={item.ticket_id}
                        className="p-3.5 rounded-2xl bg-[#F8F9FA] border border-[#ECEEF2] flex flex-col justify-between gap-2.5"
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-xs font-bold text-ink">
                              {item.ticket_code}
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-white border border-[#ECEEF2] text-[10px] font-bold text-zinc-700">
                              {item.status}
                            </span>
                          </div>
                          <div className="text-xs font-semibold text-ink flex items-center gap-1.5 flex-wrap">
                            <span>{item.assignee_name}</span>
                            <span
                              className={`inline-flex items-center gap-1 px-1.5 py-0.2 rounded-full text-[9px] font-bold border ${avail.badgeClass}`}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full ${avail.dotClass}`} />
                              {avail.label}
                            </span>
                          </div>
                          {item.location_name && (
                            <p className="text-[11px] text-zinc-500 flex items-center gap-1">
                              <MapPin className="w-3 h-3 text-zinc-400" />
                              <span>{item.location_name}</span>
                            </p>
                          )}
                          {item.pending_proposed_date && (
                            <p className="text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1">
                              Pending move to {item.pending_proposed_date}
                            </p>
                          )}
                        </div>

                        {canReschedule && (
                          <button
                            type="button"
                            onClick={() => handleOpenReschedule(item)}
                            className="w-full py-1.5 px-3 rounded-xl bg-white hover:bg-orange-50 hover:text-orange-600 border border-[#ECEEF2] text-xs font-bold text-ink transition-colors press-fx"
                          >
                            {isLead ? 'Move Schedule' : 'Request Reschedule'}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Reschedule Requests Queue */}
      <div className="bg-white border border-[#ECEEF2] rounded-3xl p-5 shadow-card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-bold text-ink">
            Reschedule Requests ({filteredRequests.length})
          </h2>
          <div className="flex items-center gap-1.5">
            {(['ALL', 'pending', 'approved', 'rejected'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setReqFilter(tab)}
                className={`px-2.5 py-1 rounded-xl text-[11px] font-bold transition-colors press-fx ${
                  reqFilter === tab
                    ? 'bg-zinc-900 text-white'
                    : 'bg-[#F8F9FA] text-zinc-600 hover:bg-zinc-200'
                }`}
              >
                {tab === 'ALL' ? 'All' : tab.charAt(0).toUpperCase() + tab.slice(1)}
              </button>
            ))}
          </div>
        </div>

        {filteredRequests.length === 0 ? (
          <p className="text-xs text-zinc-500 py-4 text-center">No reschedule requests.</p>
        ) : (
          <div className="space-y-2.5">
            {filteredRequests.map((req) => (
              <div
                key={req.id}
                className="p-3.5 rounded-2xl bg-[#F8F9FA] border border-[#ECEEF2] flex flex-col md:flex-row md:items-center justify-between gap-3"
              >
                <div className="space-y-1 text-xs">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono font-bold text-ink">{req.ticket_code}</span>
                    <span className="text-zinc-500">by {req.requester_name}</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                        req.status === 'approved'
                          ? 'bg-emerald-100 text-emerald-800'
                          : req.status === 'rejected'
                          ? 'bg-rose-100 text-rose-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {req.status}
                    </span>
                  </div>
                  <p className="text-zinc-700">
                    {req.original_date || 'Unscheduled'} &rarr; <strong>{req.proposed_date}</strong>
                    {req.reason ? ` — ${req.reason}` : ''}
                  </p>
                  {req.decision_by_name && (
                    <p className="text-[11px] text-zinc-400">
                      Reviewed by {req.decision_by_name}
                      {req.decision_note ? `: ${req.decision_note}` : ''}
                    </p>
                  )}
                </div>

                {isLead && req.status === 'pending' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      maxLength={250}
                      value={decisionNotes[req.id] || ''}
                      onChange={(e) =>
                        setDecisionNotes((prev) => ({ ...prev, [req.id]: e.target.value }))
                      }
                      placeholder="Optional note..."
                      className="px-2.5 py-1.5 rounded-xl bg-white border border-[#ECEEF2] text-xs text-ink w-40"
                    />
                    <button
                      type="button"
                      disabled={decidingId === req.id}
                      onClick={() => handleDecision(req.id, 'approve')}
                      className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1 press-fx disabled:opacity-50"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Approve</span>
                    </button>
                    <button
                      type="button"
                      disabled={decidingId === req.id}
                      onClick={() => handleDecision(req.id, 'reject')}
                      className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1 press-fx disabled:opacity-50"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Reject</span>
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Reschedule Modal */}
      {selectedAssignment && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Reschedule assignment"
        >
          <form
            onSubmit={handleSubmitReschedule}
            className="w-full max-w-md bg-white border border-[#ECEEF2] rounded-3xl shadow-2xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-ink">
                {isLead ? 'Move Schedule' : 'Request Reschedule'} — {selectedAssignment.ticket_code}
              </h3>
              <button
                type="button"
                onClick={() => setSelectedAssignment(null)}
                className="p-1 rounded-lg text-zinc-400 hover:text-zinc-600"
                aria-label="Close reschedule dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-ink">
                Proposed Date
              </label>
              <input
                type="date"
                required
                value={proposedDate}
                onChange={(e) => setProposedDate(e.target.value)}
                aria-label="Proposed date"
                className="w-full px-3 py-2 rounded-xl bg-[#F8F9FA] border border-[#ECEEF2] text-xs text-ink"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-ink">
                Reason (optional)
              </label>
              <textarea
                rows={2}
                maxLength={250}
                value={rescheduleReason}
                onChange={(e) => setRescheduleReason(e.target.value)}
                placeholder="e.g., Waiting on parts..."
                className="w-full px-3 py-2 rounded-xl bg-[#F8F9FA] border border-[#ECEEF2] text-xs text-ink resize-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setSelectedAssignment(null)}
                className="px-3.5 py-2 rounded-xl bg-zinc-100 hover:bg-zinc-200 text-zinc-700 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmittingReschedule || !proposedDate}
                className="px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                {isSubmittingReschedule && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{isLead ? 'Confirm Move' : 'Submit Request'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
