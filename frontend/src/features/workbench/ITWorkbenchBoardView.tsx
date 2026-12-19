// @spec FR-QUEUE-02 & FR-TICK-03: v3 Light Mode Active Workbench Hub (Bench Picker + 3-Col Focus Console)
import React, { useState, useEffect, useRef } from 'react';
import {
  Wrench,
  CheckCircle2,
  Clock,
  MapPin,
  MessageSquare,
  Send,
  User,
  Copy,
  ArrowRight,
  ArrowLeft,
  ArrowUpRight,
  Check,
  UserCheck,
  Users,
  Inbox,
  AlertCircle,
  RefreshCw,
  Tag,
  FileText,
  Save,
  Pause,
  Play,
  CalendarClock,
} from 'lucide-react';
import { getManilaDateIso } from '../../utils/manilaDate';
import { calendarApi, extractApiErrorMessage } from '../../api/client';
import { useAppStore } from '../../store/useAppStore';
import { SupportMode, Ticket, TicketStatus } from '../../types/ticket';
import { StatusBadge } from '../../components/common/StatusBadge';
import { DiagnosedTaskSelector } from '../../components/tickets/DiagnosedTaskSelector';
import { TicketChecklistSection } from '../../components/tickets/checklist/TicketChecklistSection';
import { canEditTicket } from '../../store/slices/ticketOperationsSlice';
import { formatStandardTime } from '../../utils/timeFormat';

function formatHMS(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  return [hrs, mins, secs].map((n) => String(n).padStart(2, '0')).join(':');
}

function formatManilaTime(iso?: string | null): string | null {
  if (!iso) return null;
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return null;
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Manila',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).format(dt);
}

const WORKBENCH_QUICK_REPLIES = [
  'Please share your AnyDesk ID so I can check remotely.',
  'I am heading to your terminal booth now.',
  'Please restart the application and check if the error is gone.',
  'Please test the printer/PC now and click Confirm Closure if fixed.',
];

export const ITWorkbenchBoardView: React.FC = () => {
  const tickets = useAppStore((state) => state.tickets);
  const activeWorkbenchTicketId = useAppStore((state) => state.activeWorkbenchTicketId);
  const setActiveWorkbenchTicketId = useAppStore((state) => state.setActiveWorkbenchTicketId);
  const workbenchTicket = useAppStore((state) => state.workbenchTicket);
  const isWorkbenchLoading = useAppStore((state) => state.isWorkbenchLoading);
  const workbenchError = useAppStore((state) => state.workbenchError);
  const fetchWorkbenchTicketApi = useAppStore((state) => state.fetchWorkbenchTicketApi);
  const fetchTicketCommentsApi = useAppStore((state) => state.fetchTicketCommentsApi);
  const updateTicketMode = useAppStore((state) => state.updateTicketMode);
  const requestValidation = useAppStore((state) => state.requestValidation);
  const setSelectedTicketId = useAppStore((state) => state.setSelectedTicketId);
  const setActiveView = useAppStore((state) => state.setActiveView);
  const copyTicketShareLink = useAppStore((state) => state.copyTicketShareLink);
  const sendTicketMessageApi = useAppStore((state) => state.sendTicketMessageApi);
  const updateTicketStatusApi = useAppStore((state) => state.updateTicketStatusApi);
  const pauseTicketWorkApi = useAppStore((state) => state.pauseTicketWorkApi);
  const resumeTicketWorkApi = useAppStore((state) => state.resumeTicketWorkApi);
  const startRepairApi = useAppStore((state) => state.startRepairApi);
  const claimTicketApi = useAppStore((state) => state.claimTicketApi);
  const rescheduleAssignmentApi = useAppStore((state) => state.rescheduleAssignmentApi);
  const fetchQueueApi = useAppStore((state) => state.fetchQueueApi);
  const addToast = useAppStore((state) => state.addToast);
  const updateTicketDescription = useAppStore((state) => state.updateTicketDescription);
  const currentUser = useAppStore((state) => state.currentUser);
  const isAdmin = currentUser?.role === 'admin' || currentUser?.role === 'supervisor';
  const isIntern = currentUser?.role === 'intern';
  const [adminWorkbenchFilter, setAdminWorkbenchFilter] = useState<'claimed' | 'assigned'>('claimed');
  const [isTogglingPause, setIsTogglingPause] = useState(false);
  const [isStartingRepair, setIsStartingRepair] = useState(false);
  const [isReschedulingVisit, setIsReschedulingVisit] = useState(false);
  const [wbVisitDate, setWbVisitDate] = useState(() => getManilaDateIso(0));
  const [wbVisitReason, setWbVisitReason] = useState('');
  const [isSavingWbVisit, setIsSavingWbVisit] = useState(false);
  const [isMarkingWbVisited, setIsMarkingWbVisited] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const [chatDraft, setChatDraft] = useState('');
  const [diagnosisDraft, setDiagnosisDraft] = useState('');
  const [isSavingDiagnosis, setIsSavingDiagnosis] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [quickReplyPulse, setQuickReplyPulse] = useState(false);

  const composerInputRef = useRef<HTMLInputElement | null>(null);

  const isMyTicket = (t: Ticket | null | undefined): boolean => {
    if (!t || !currentUser) return false;
      const matchId =
      t.assigned_tech_id === currentUser.id ||
      t.workedById === currentUser.id ||
      Boolean(t.collaborator_ids?.includes(currentUser.id));
    const matchName =
      Boolean(currentUser.name) &&
      Boolean(t.workedBy) &&
      t.workedBy!.toLowerCase() === currentUser.name.toLowerCase();
    const matchUsername =
      Boolean(currentUser.username) &&
      Boolean(t.assigned_tech_id) &&
      t.assigned_tech_id === currentUser.username;
    return Boolean(matchId || matchName || matchUsername);
  };

  // Claimed tickets owned by current user
  const myClaimedTickets = tickets.filter(
    (t) =>
      (t.status === 'PROG' || (t.status as string) === 'PVER' || t.status === 'RESL') &&
      isMyTicket(t)
  );

  // All in-progress/assigned tickets across the team (for Admin oversight)
  const allAssignedTickets = tickets.filter(
    (t) =>
      (t.status === 'PROG' || (t.status as string) === 'PVER' || t.status === 'RESL') &&
      Boolean(t.assigned_tech_id || t.workedById || t.workedBy)
  );

  const progTickets = isAdmin
    ? adminWorkbenchFilter === 'assigned'
      ? allAssignedTickets
      : myClaimedTickets
    : myClaimedTickets;

  const rawFocusedTicket = activeWorkbenchTicketId
    ? tickets.find((t) => t.id === activeWorkbenchTicketId) ?? workbenchTicket
    : null;

  const focusedTicket = rawFocusedTicket;
  const isOwner = canEditTicket(currentUser, focusedTicket);
  const isPrimaryOwner = Boolean(
    currentUser &&
      focusedTicket &&
      (focusedTicket.assigned_tech_id === currentUser.id ||
        focusedTicket.workedById === currentUser.id ||
        (focusedTicket.workedBy &&
          focusedTicket.workedBy.toLowerCase() === currentUser.name.toLowerCase()))
  );
  const canRescheduleFocusedTicket = Boolean(
    focusedTicket &&
      (isPrimaryOwner || isAdmin) &&
      focusedTicket.status !== 'RESL' &&
      focusedTicket.status !== 'CLSD'
  );
  const hasValidationBanner = Boolean(
    focusedTicket &&
      focusedTicket.status !== 'CLSD' &&
      (focusedTicket.status === 'RESL' || focusedTicket.validationRequested)
  );

  // Poll comments for focused ticket
  useEffect(() => {
    if (!focusedTicket?.id) return;
    fetchTicketCommentsApi(focusedTicket.id);

    const interval = setInterval(() => {
      fetchTicketCommentsApi(focusedTicket.id);
    }, 5000);

    return () => clearInterval(interval);
  }, [focusedTicket?.id, fetchTicketCommentsApi]);

  // Load ticket by ID if absent from tickets and workbenchTicket
  useEffect(() => {
    if (activeWorkbenchTicketId && !focusedTicket && !isWorkbenchLoading && !workbenchError) {
      fetchWorkbenchTicketApi(activeWorkbenchTicketId);
    }
  }, [activeWorkbenchTicketId, focusedTicket, isWorkbenchLoading, workbenchError, fetchWorkbenchTicketApi]);

  useEffect(() => {
    if (focusedTicket) {
      setDiagnosisDraft(focusedTicket.technicianDiagnosis || focusedTicket.description || '');
    } else {
      setDiagnosisDraft('');
    }
  }, [focusedTicket?.id]);

  // Tick 1s live timer while repair is started and ticket is in PROG
  useEffect(() => {
    if (!focusedTicket || focusedTicket.status !== 'PROG' || !focusedTicket.repairStartedAt) {
      return;
    }
    setNowMs(Date.now());
    const interval = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(interval);
  }, [
    focusedTicket?.id,
    focusedTicket?.status,
    focusedTicket?.repairStartedAt,
    focusedTicket?.isPaused,
    focusedTicket?.pausedAt,
  ]);

  const handleSaveDiagnosis = async () => {
    if (!focusedTicket || !isOwner) return;
    setIsSavingDiagnosis(true);
    try {
      await updateTicketDescription(focusedTicket.id, diagnosisDraft);
    } finally {
      setIsSavingDiagnosis(false);
    }
  };

  const messages = focusedTicket?.messages ?? [];

  const handleSendWorkbenchChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!focusedTicket || !isOwner || !chatDraft.trim()) return;
    const msg = chatDraft.trim();
    setChatDraft('');
    const res = await sendTicketMessageApi(focusedTicket.id, msg, false);
    if (res === false) {
      setChatDraft(msg);
    }
  };

  const handleQuickReply = (preset: string) => {
    if (!focusedTicket || !isOwner) return;
    sendTicketMessageApi(focusedTicket.id, preset, false);
    composerInputRef.current?.focus();
    setQuickReplyPulse(true);
    window.setTimeout(() => setQuickReplyPulse(false), 450);
  };

  const handleCopyLink = async () => {
    if (!focusedTicket) return;
    if (focusedTicket.closureUrl) {
      try {
        if (!navigator.clipboard?.writeText) {
          throw new Error('Clipboard API unavailable');
        }
        await navigator.clipboard.writeText(focusedTicket.closureUrl);
        setCopiedLink(true);
        addToast('Viber Link Copied', `Direct resolution URL copied for ${focusedTicket.ticketCode}`, 'success');
        setTimeout(() => setCopiedLink(false), 2000);
      } catch {
        addToast('Copy Failed', 'Could not write link to clipboard. Please copy it manually.', 'warning');
      }
      return;
    }
    const res = await copyTicketShareLink(focusedTicket.ticketCode, focusedTicket.id, {
      mode: focusedTicket.status === 'RESL' ? 'validation' : 'auto',
    });
    if (res.success) {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    }
  };

  const getPriorityBadge = (priority: Ticket['priority']) => {
    switch (priority) {
      case 'Critical':
        return 'bg-rose-50 text-rose-700 border-rose-200';
      case 'High':
        return 'bg-amber-50 text-amber-700 border-amber-200';
      case 'Medium':
        return 'bg-sky-50 text-sky-700 border-sky-200';
      case 'Low':
        return 'bg-zinc-100 text-zinc-600 border-zinc-200';
    }
  };

  if (activeWorkbenchTicketId && isWorkbenchLoading && !focusedTicket) {
    return (
      <div className="space-y-4 pb-12 animate-fade-in">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setActiveWorkbenchTicketId(null)}
            className="py-1.5 px-3 rounded-xl bg-surface border border-line text-xs font-semibold text-ink-subtle hover:text-ink transition-colors press-fx"
          >
            ← Back to Workbench List
          </button>
        </div>
        <div className="p-16 text-center bg-surface border border-line rounded-2xl shadow-card space-y-3">
          <RefreshCw className="w-8 h-8 animate-spin mx-auto text-orange-500" />
          <h3 className="text-sm font-bold text-ink">Loading Workbench Ticket...</h3>
          <p className="text-xs text-ink-subtle">Fetching canonical ticket record from server</p>
        </div>
      </div>
    );
  }

  if (activeWorkbenchTicketId && workbenchError && !focusedTicket) {
    return (
      <div className="space-y-4 pb-12 animate-fade-in">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setActiveWorkbenchTicketId(null)}
            className="py-1.5 px-3 rounded-xl bg-surface border border-line text-xs font-semibold text-ink-subtle hover:text-ink transition-colors press-fx"
          >
            ← Back to Workbench List
          </button>
        </div>
        <div className="p-16 text-center bg-surface border border-rose-200 rounded-2xl shadow-card space-y-3">
          <AlertCircle className="w-8 h-8 mx-auto text-rose-500" />
          <h3 className="text-sm font-bold text-rose-700">Failed to Load Workbench Ticket</h3>
          <p className="text-xs text-ink-subtle max-w-sm mx-auto">{workbenchError}</p>
          <button
            type="button"
            onClick={() => fetchWorkbenchTicketApi(activeWorkbenchTicketId)}
            className="px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold transition-colors press-fx"
          >
            Retry Loading
          </button>
        </div>
      </div>
    );
  }

  // =========================================================================
  // STATE 1: BENCH PICKER (No Ticket Selected)
  // =========================================================================
  const activeProgCount = progTickets.filter((t) => t.status === 'PROG').length;
  const pausedCount = progTickets.filter((t) => t.status === 'PROG' && t.isPaused).length;
  const awaitingSignOffCount = progTickets.filter(
    (t) => t.status === 'RESL' || (t.status as string) === 'PVER'
  ).length;
  const openPoolCount = tickets.filter((t) => t.status === 'OPEN').length;

  if (!focusedTicket) {
    return (
      <div className="space-y-5 pb-8 animate-fade-in">
        {/* Top 4-Card Workbench Metric Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          {/* Hero Orange Card */}
          <div className="rounded-2xl bg-gradient-to-br from-orange-500 to-orange-600 text-white p-4 shadow-md relative overflow-hidden flex flex-col justify-between animate-card-in stagger-1 card-hover-lift">
            <div className="w-20 h-20 rounded-full bg-white/10 absolute -right-5 -bottom-5 pointer-events-none" />
            <div className="flex items-center justify-between gap-2 relative z-10">
              <span className="text-[11px] font-bold uppercase tracking-wider text-orange-100">
                {isAdmin && adminWorkbenchFilter === 'assigned' ? 'Team Assigned Bench' : 'My Assigned Bench'}
              </span>
              <Wrench className="w-4 h-4 text-orange-100 shrink-0" />
            </div>
            <div className="flex items-baseline justify-between gap-2 mt-2 relative z-10">
              <span className="text-2xl font-extrabold tabular-nums">{progTickets.length}</span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-black/20 text-orange-50">
                Select ticket below
              </span>
            </div>
          </div>

          {/* Active Repairs Card */}
          <div className="rounded-2xl bg-surface border border-line p-4 shadow-card flex flex-col justify-between animate-card-in stagger-2 card-hover-lift">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-ink-subtle">
                In Progress (PROG)
              </span>
              <span className="w-2 h-2 rounded-full bg-indigo-600 animate-pulse" />
            </div>
            <div className="flex items-baseline justify-between gap-2 mt-2">
              <span className="text-2xl font-extrabold text-ink tabular-nums">{activeProgCount}</span>
              <span className="text-[11px] font-semibold text-ink-subtle tabular-nums">
                {pausedCount > 0 ? `${pausedCount} paused` : 'Active bench timers'}
              </span>
            </div>
          </div>

          {/* Awaiting Employee Sign-Off Card */}
          <div className="rounded-2xl bg-surface border border-line p-4 shadow-card flex flex-col justify-between animate-card-in stagger-3 card-hover-lift">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-ink-subtle">
                Pending Sign-Off
              </span>
              <Clock className="w-4 h-4 text-amber-600 shrink-0" />
            </div>
            <div className="flex items-baseline justify-between gap-2 mt-2">
              <span className="text-2xl font-extrabold text-ink tabular-nums">{awaitingSignOffCount}</span>
              <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                Validation pending
              </span>
            </div>
          </div>

          {/* Open Pool Shortcut Card */}
          <button
            type="button"
            disabled={isIntern}
            onClick={() => !isIntern && setActiveView('tickets')}
            className="text-left rounded-2xl bg-surface border border-line hover:border-orange-300 disabled:opacity-60 disabled:cursor-not-allowed p-4 shadow-card flex flex-col justify-between animate-card-in stagger-4 card-hover-lift press-fx"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-ink-subtle">
                Open Dispatch Pool
              </span>
              <Inbox className="w-4 h-4 text-orange-500 shrink-0" />
            </div>
            <div className="flex items-baseline justify-between gap-2 mt-2">
              <span className="text-2xl font-extrabold text-ink tabular-nums">{openPoolCount}</span>
              {!isIntern && (
                <span className="text-[11px] font-bold text-orange-600 inline-flex items-center gap-0.5">
                  Browse Lists <ArrowRight className="w-3 h-3" />
                </span>
              )}
            </div>
          </button>
        </div>

        {/* Filter & Navigation Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="w-1 h-4 rounded-full bg-orange-500" />
            <h2 className="text-sm font-bold text-ink">
              {isAdmin
                ? adminWorkbenchFilter === 'claimed'
                  ? `Your Claimed Bench (${progTickets.length})`
                  : `Team Assigned Active Tickets (${progTickets.length})`
                : `Your Assigned Active Bench (${progTickets.length})`}
            </h2>
          </div>

          <div className="flex items-center gap-2.5">
            {isAdmin && (
              <div className="inline-flex items-center bg-surface p-1 rounded-xl border border-line shadow-2xs">
                <button
                  type="button"
                  onClick={() => setAdminWorkbenchFilter('claimed')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all duration-150 ${
                    adminWorkbenchFilter === 'claimed'
                      ? 'bg-orange-500 text-white shadow-xs'
                      : 'text-ink-subtle hover:text-ink'
                  }`}
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>Claimed Tickets ({myClaimedTickets.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAdminWorkbenchFilter('assigned')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all duration-150 ${
                    adminWorkbenchFilter === 'assigned'
                      ? 'bg-orange-500 text-white shadow-xs'
                      : 'text-ink-subtle hover:text-ink'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>Assigned Tickets ({allAssignedTickets.length})</span>
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => setActiveView('tickets')}
              className={`px-3.5 py-2 rounded-xl bg-surface hover:bg-orange-50 text-ink border border-line text-xs font-semibold inline-flex items-center gap-1.5 shadow-2xs transition-colors press-fx ${
                isIntern ? 'hidden' : ''
              }`}
            >
              <Inbox className="w-3.5 h-3.5 text-orange-500" />
              <span>Browse All Ticket Lists</span>
            </button>
          </div>
        </div>

        {/* Ticket Grid */}
        {progTickets.length === 0 ? (
          <div className="bg-surface border border-line rounded-2xl p-10 text-center shadow-card space-y-3 animate-card-in">
            <div className="w-12 h-12 rounded-2xl bg-orange-50 text-orange-500 border border-orange-200/70 flex items-center justify-center mx-auto">
              <Wrench className="w-6 h-6" />
            </div>
            <div className="max-w-sm mx-auto space-y-1">
              <h3 className="text-sm font-bold text-ink">
                {isAdmin
                  ? adminWorkbenchFilter === 'claimed'
                    ? 'No personal claimed tickets'
                    : 'No active tickets currently assigned'
                  : isIntern
                  ? 'No active workbench ticket assigned'
                  : 'No active repairs on your bench'}
              </h3>
              <p className="text-xs text-ink-subtle">
                {isAdmin
                  ? adminWorkbenchFilter === 'claimed'
                    ? 'You have not claimed any tickets under your personal account. Switch to "Assigned Tickets" or browse ticket lists to assign or claim.'
                    : 'There are currently no tickets in progress across the technician team.'
                  : 'You currently have no tickets in progress. Claim an open ticket from Ticket Lists to start working.'}
              </p>
            </div>
            {!isIntern && (
              <button
                type="button"
                onClick={() => setActiveView('tickets')}
                className="px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm transition-all press-fx"
              >
                <span>Browse Open Tickets</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {progTickets.map((ticket, idx) => (
              <div
                key={ticket.id}
                role="button"
                tabIndex={0}
                onClick={() => setActiveWorkbenchTicketId(ticket.id)}
                onKeyDown={(e) => {
                  if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    setActiveWorkbenchTicketId(ticket.id);
                  }
                }}
                className={`bg-surface border border-line hover:border-orange-300 rounded-2xl p-5 shadow-card flex flex-col justify-between space-y-4 cursor-pointer group card-hover-lift focus:outline-none focus:ring-2 focus:ring-orange-500/40 animate-card-in stagger-${
                  (idx % 6) + 1
                }`}
              >
                <div className="space-y-3">
                  {/* Card Top: Unified Mono Code, Status, Mode, Priority */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-lg bg-canvas border border-line text-ink group-hover:bg-orange-500 group-hover:text-white group-hover:border-orange-500 transition-colors shrink-0 whitespace-nowrap">
                        {ticket.ticketCode}
                      </span>
                      <StatusBadge status={ticket.status} size="sm" />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-md bg-canvas text-ink-muted border border-line">
                        {ticket.mode === 'SITE' ? 'On-Site' : 'Remote'}
                      </span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${getPriorityBadge(
                          ticket.priority
                        )}`}
                      >
                        {ticket.priority}
                      </span>
                    </div>
                  </div>

                  {/* Task Title & Description */}
                  <div>
                    <h3 className="text-sm font-bold text-ink group-hover:text-orange-600 transition-colors line-clamp-1">
                      {ticket.task}
                    </h3>
                    <p className="text-xs text-ink-subtle line-clamp-2 mt-1">
                      {ticket.description || 'No description provided.'}
                    </p>
                  </div>

                  {/* Terminal & Requestor Details */}
                  <div className="space-y-1 pt-2 border-t border-line-subtle text-[11px] text-ink-subtle">
                    <div className="flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-orange-500 shrink-0" />
                      <span className="font-semibold text-ink truncate">
                        {ticket.location} ({ticket.locationCode}) • {ticket.department}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <User className="w-3.5 h-3.5 text-ink-faint shrink-0" />
                      <span className="truncate">Requestor: {ticket.requestor}</span>
                    </div>
                    {(isAdmin || !isMyTicket(ticket)) && ticket.workedBy && (
                      <div className="flex items-center gap-1.5 text-ink-subtle">
                        <UserCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span className="truncate font-medium">
                          Assigned: <strong className="text-ink">{ticket.workedBy}</strong>
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Card Bottom */}
                <div
                  className="pt-3 border-t border-line-subtle flex items-center justify-between gap-2"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center gap-2.5 text-xs text-ink-subtle">
                    <span className="inline-flex items-center gap-1 font-mono text-[11px] text-orange-600 font-semibold">
                      <Clock className="w-3.5 h-3.5" />
                      {formatStandardTime(ticket.timeStarted)}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[11px] text-ink-faint tabular-nums">
                      <MessageSquare className="w-3 h-3" />
                      {ticket.messages?.length ?? 0}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setActiveWorkbenchTicketId(ticket.id)}
                    className="px-3.5 py-1.5 rounded-xl bg-orange-500 hover:bg-orange-600 active:scale-95 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-2xs transition-all"
                  >
                    <span>Open in Workbench</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // STATE 2: 2-COLUMN FOCUSED REPAIR CONSOLE
  // Maximizes desktop horizontal space: Center Repair & SOP | Right Live Chat
  // =========================================================================
  const isRepairStarted = Boolean(focusedTicket.repairStartedAt);
  let activeRepairSeconds = 0;
  let totalPausedSeconds = 0;
  let currentPauseSeconds = 0;

  if (focusedTicket.status === 'PROG' && focusedTicket.repairStartedAt) {
    const startMs = Date.parse(focusedTicket.repairStartedAt);
    const priorActive = focusedTicket.activeLaborSeconds ?? 0;
    if (focusedTicket.isPaused) {
      const pausedMs = focusedTicket.pausedAt ? Date.parse(focusedTicket.pausedAt) : nowMs;
      activeRepairSeconds =
        focusedTicket.activeLaborSeconds != null
          ? priorActive
          : Math.max(0, Math.floor((pausedMs - startMs) / 1000));
      const elapsedSinceStart = Math.max(activeRepairSeconds, Math.floor((nowMs - startMs) / 1000));
      totalPausedSeconds = Math.max(0, elapsedSinceStart - activeRepairSeconds);
      currentPauseSeconds = Math.max(0, Math.floor((nowMs - pausedMs) / 1000));
    } else {
      const segStartMs = Date.parse(
        focusedTicket.currentIntervalStartedAt || focusedTicket.repairStartedAt
      );
      activeRepairSeconds = priorActive + Math.max(0, Math.floor((nowMs - segStartMs) / 1000));
      const elapsedSinceStart = Math.max(activeRepairSeconds, Math.floor((nowMs - startMs) / 1000));
      totalPausedSeconds = Math.max(0, elapsedSinceStart - activeRepairSeconds);
    }
  } else if (focusedTicket.status === 'RESL' || focusedTicket.status === 'CLSD') {
    activeRepairSeconds =
      focusedTicket.activeLaborSeconds ??
      Math.round((focusedTicket.activeMinutes ?? (focusedTicket.duration ?? 0) * 60) * 60);
    const totalElapsedSeconds = Math.round((focusedTicket.elapsedMinutes ?? 0) * 60);
    totalPausedSeconds = Math.max(0, totalElapsedSeconds - activeRepairSeconds);
  }

  const acceptedLabel =
    formatManilaTime(focusedTicket.claimedAt) ||
    (focusedTicket.dateStarted && focusedTicket.timeStarted
      ? `${focusedTicket.dateStarted} • ${formatStandardTime(focusedTicket.timeStarted)}`
      : formatManilaTime(focusedTicket.createdAt));
  const repairStartedLabel = formatManilaTime(focusedTicket.repairStartedAt);

  return (
    <div className="space-y-4 pb-8 animate-fade-in">
      {/* Slim Single-Row Console Action Bar */}
      <div className="bg-surface border border-line rounded-2xl px-4 py-2.5 shadow-card flex flex-wrap items-center justify-between gap-2.5 relative z-30">
        <button
          type="button"
          onClick={() => setActiveWorkbenchTicketId(null)}
          className="px-3 py-1.5 rounded-xl bg-canvas hover:bg-orange-50 hover:text-orange-600 border border-line text-ink-muted text-xs font-bold inline-flex items-center gap-1.5 transition-colors press-fx"
          title="Return to Active Bench Ticket Picker"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to My Bench</span>
        </button>

        {/* Right Controls: Copy Link + Timer/Repair Controls + Drawer */}
        <div className="flex flex-wrap items-center gap-2">

          {!hasValidationBanner && (
            <button
              type="button"
              onClick={handleCopyLink}
              className="px-3 py-1.5 rounded-xl bg-canvas hover:bg-orange-50 text-ink border border-line text-xs font-semibold inline-flex items-center gap-1.5 transition-colors press-fx"
              title="Copy employee confirmation link"
            >
              {copiedLink ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-500" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-orange-500" />
                  <span>Copy Link</span>
                </>
              )}
            </button>
          )}

          {focusedTicket.status === 'CLSD' ||
          focusedTicket.status === 'RESL' ||
          (focusedTicket.status as string) === 'PVER' ? (
            isRepairStarted || activeRepairSeconds > 0 ? (
              <div
                data-testid="workbench-repair-timer"
                className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-mono font-bold inline-flex items-center gap-2 tabular-nums"
              >
                <Clock className="w-3.5 h-3.5 text-emerald-600" />
                <span>Repair: {formatHMS(activeRepairSeconds)}</span>
                {totalPausedSeconds > 0 && (
                  <span className="text-[11px] font-semibold text-amber-700">
                    • Paused {formatHMS(totalPausedSeconds)}
                  </span>
                )}
              </div>
            ) : null
          ) : focusedTicket.status === 'OPEN' ? (
            <button
              type="button"
              onClick={async () => {
                await claimTicketApi(focusedTicket.id);
              }}
              className="px-4 py-1.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition-colors press-fx"
            >
              <UserCheck className="w-4 h-4" />
              <span>Accept / Claim Ticket</span>
            </button>
          ) : isOwner ? (
            <div className="flex flex-wrap items-center gap-2">
              {focusedTicket.status === 'PROG' && !isRepairStarted ? (
                <>
                  <div
                    data-testid="workbench-repair-timer"
                    className="px-3 py-1.5 rounded-xl bg-canvas border border-line text-ink-subtle text-xs font-mono font-bold inline-flex items-center gap-1.5 tabular-nums"
                    title="Repair timer starts when you click Start Repairing"
                  >
                    <Clock className="w-3.5 h-3.5 text-ink-faint" />
                    <span>00:00:00</span>
                    <span className="text-[10px] font-sans font-semibold text-ink-faint">
                      Ready
                    </span>
                  </div>
                  <button
                    type="button"
                    data-testid="workbench-start-repair"
                    disabled={isStartingRepair}
                    onClick={async () => {
                      if (isStartingRepair) return;
                      setIsStartingRepair(true);
                      try {
                        await startRepairApi(focusedTicket.id);
                      } finally {
                        setIsStartingRepair(false);
                      }
                    }}
                    className="px-3.5 py-1.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition-colors press-fx disabled:opacity-50"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>{isStartingRepair ? 'Starting...' : 'Start Repairing'}</span>
                  </button>
                </>
              ) : focusedTicket.status === 'PROG' ? (
                <>
                  <div
                    data-testid="workbench-repair-timer"
                    className={`px-3 py-1.5 rounded-xl border text-xs font-mono font-bold inline-flex items-center gap-1.5 tabular-nums ${
                      focusedTicket.isPaused
                        ? 'bg-zinc-100 border-zinc-300 text-zinc-700 dark:bg-zinc-900 dark:border-zinc-700 dark:text-zinc-300'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-300'
                    }`}
                  >
                    <span
                      className={`w-2 h-2 rounded-full ${
                        focusedTicket.isPaused ? 'bg-zinc-400' : 'bg-emerald-500 animate-pulse'
                      }`}
                    />
                    <span>{formatHMS(activeRepairSeconds)}</span>
                    {!focusedTicket.isPaused && totalPausedSeconds > 0 && (
                      <span className="text-[10px] text-ink-faint font-semibold">
                        (Paused {formatHMS(totalPausedSeconds)})
                      </span>
                    )}
                  </div>

                  {focusedTicket.isPaused && (
                    <div
                      data-testid="workbench-paused-timer"
                      className="px-2.5 py-1.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-800 dark:bg-amber-950/40 dark:border-amber-700 dark:text-amber-300 text-xs font-mono font-bold inline-flex items-center gap-1.5 tabular-nums"
                      title={`Total paused: ${formatHMS(totalPausedSeconds)}`}
                    >
                      <Pause className="w-3 h-3 text-amber-600 animate-pulse" />
                      <span>Paused {formatHMS(currentPauseSeconds)}</span>
                    </div>
                  )}

                  <button
                    type="button"
                    data-testid="workbench-pause-toggle"
                    disabled={isTogglingPause}
                    onClick={async () => {
                      if (isTogglingPause) return;
                      setIsTogglingPause(true);
                      try {
                        if (focusedTicket.isPaused) {
                          await resumeTicketWorkApi(focusedTicket.id);
                        } else {
                          await pauseTicketWorkApi(focusedTicket.id);
                        }
                      } finally {
                        setIsTogglingPause(false);
                      }
                    }}
                    className={`px-3 py-1.5 rounded-xl text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-2xs transition-colors press-fx disabled:opacity-50 ${
                      focusedTicket.isPaused
                        ? 'bg-emerald-600 hover:bg-emerald-700'
                        : 'bg-amber-600 hover:bg-amber-700'
                    }`}
                  >
                    {focusedTicket.isPaused ? (
                      <>
                        <Play className="w-3.5 h-3.5" />
                        <span>{isTogglingPause ? 'Resuming...' : 'Resume Work'}</span>
                      </>
                    ) : (
                      <>
                        <Pause className="w-3.5 h-3.5" />
                        <span>{isTogglingPause ? 'Pausing...' : 'Pause Work'}</span>
                      </>
                    )}
                  </button>
                </>
              ) : null}

              <button
                type="button"
                onClick={async () => {
                  await updateTicketStatusApi(focusedTicket.id, 'RESL', focusedTicket.mode);
                }}
                className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-2xs transition-colors press-fx"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Mark Repair Resolved</span>
              </button>
            </div>
          ) : (
            <div className="px-3 py-1.5 rounded-xl bg-canvas border border-line text-ink-subtle text-xs font-semibold inline-flex items-center gap-1.5">
              <User className="w-3.5 h-3.5 text-ink-faint" />
              <span>Assigned to {focusedTicket.workedBy || 'another technician'}</span>
            </div>
          )}

          <button
            type="button"
            onClick={() => setSelectedTicketId(focusedTicket.id)}
            className="w-8 h-8 rounded-xl bg-canvas hover:bg-orange-500 text-ink hover:text-white border border-line flex items-center justify-center transition-colors press-fx"
            title="Open 15-Column Job Log Side Drawer"
            aria-label="Open 15-Column Job Log Side Drawer"
          >
            <ArrowUpRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Simplified Header Card (relative z-20 & no transform so DiagnosedTaskSelector popover sits above lower cards) */}
      <div className="bg-surface border border-line rounded-2xl p-4 shadow-card space-y-3.5 relative z-20">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-orange-500 text-white flex items-center justify-center shrink-0 shadow-2xs">
              <Wrench className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm sm:text-base font-bold text-ink">
                  {focusedTicket.task} — {focusedTicket.location}
                </h2>
                <span className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded-md bg-canvas/80 text-ink-subtle border border-line/70 opacity-75">
                  {focusedTicket.ticketCode}
                </span>
                <span className="inline-flex items-center gap-1.5 opacity-75">
                  <StatusBadge status={focusedTicket.status} size="sm" />
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${getPriorityBadge(
                      focusedTicket.priority
                    )}`}
                  >
                    {focusedTicket.priority}
                  </span>
                </span>
                {focusedTicket.status === 'CLSD' && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold opacity-85">
                    <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                    <span>Closed &amp; Verified</span>
                  </span>
                )}
                {focusedTicket.scheduledDate && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-canvas text-ink-muted border border-line text-[10px] font-semibold">
                    <CalendarClock className="w-3 h-3 text-orange-500" />
                    <span>Visit: {focusedTicket.scheduledDate}</span>
                  </span>
                )}
                {focusedTicket.visitCompletedAt && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-teal-100 text-teal-800 border border-teal-300 dark:bg-teal-950/60 dark:text-teal-200 dark:border-teal-700 text-[10px] font-bold">
                    <CheckCircle2 className="w-3 h-3" />
                    <span>Site Visited</span>
                  </span>
                )}
                {canRescheduleFocusedTicket && focusedTicket.scheduledDate && !focusedTicket.visitCompletedAt && (
                  <button
                    type="button"
                    disabled={isMarkingWbVisited}
                    onClick={async () => {
                      setIsMarkingWbVisited(true);
                      try {
                        await calendarApi.markVisitComplete(focusedTicket.id);
                        addToast('Site Visited', `${focusedTicket.ticketCode} marked as visited (repair can continue).`, 'success');
                        await Promise.all([
                          fetchWorkbenchTicketApi(focusedTicket.id),
                          fetchQueueApi(),
                        ]);
                      } catch (err: unknown) {
                        addToast('Action Failed', extractApiErrorMessage(err, 'Failed to mark site visit complete'), 'warning');
                      } finally {
                        setIsMarkingWbVisited(false);
                      }
                    }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-teal-600 hover:bg-teal-700 text-white text-[11px] font-bold transition-colors press-fx disabled:opacity-50"
                  >
                    <Check className="w-3 h-3" />
                    <span>{isMarkingWbVisited ? 'Saving...' : 'Mark Site Visited'}</span>
                  </button>
                )}
                {canRescheduleFocusedTicket && !isReschedulingVisit && (
                  <button
                    type="button"
                    onClick={() => {
                      setWbVisitDate(focusedTicket.scheduledDate || getManilaDateIso(0));
                      setWbVisitReason('');
                      setIsReschedulingVisit(true);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-surface hover:bg-orange-50 border border-line hover:border-orange-300 text-orange-600 text-[11px] font-bold transition-colors press-fx"
                  >
                    <CalendarClock className="w-3 h-3" />
                    <span>{focusedTicket.scheduledDate ? 'Reschedule' : 'Set Visit Date'}</span>
                  </button>
                )}
              </div>
              {canRescheduleFocusedTicket && isReschedulingVisit && (
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <input
                    type="date"
                    aria-label="Workbench planned visit date"
                    min={getManilaDateIso(0)}
                    value={wbVisitDate}
                    onChange={(e) => setWbVisitDate(e.target.value)}
                    className="px-2 py-1 rounded-lg bg-canvas border border-line text-xs font-semibold text-ink focus:border-orange-500 focus:outline-none"
                  />
                  {focusedTicket.scheduledDate && (
                    <input
                      type="text"
                      aria-label="Workbench reschedule reason"
                      maxLength={250}
                      placeholder="Reason (optional)"
                      value={wbVisitReason}
                      onChange={(e) => setWbVisitReason(e.target.value)}
                      className="px-2.5 py-1 rounded-lg bg-canvas border border-line text-xs text-ink placeholder:text-ink-faint focus:border-orange-500 focus:outline-none w-44"
                    />
                  )}
                  <button
                    type="button"
                    disabled={
                      isSavingWbVisit ||
                      !wbVisitDate ||
                      (Boolean(focusedTicket.scheduledDate) &&
                        wbVisitDate === focusedTicket.scheduledDate)
                    }
                    onClick={async () => {
                      setIsSavingWbVisit(true);
                      try {
                        const ok = await rescheduleAssignmentApi(focusedTicket.id, {
                          proposed_date: wbVisitDate,
                          reason: focusedTicket.scheduledDate ? wbVisitReason.trim() || null : null,
                        });
                        if (ok) {
                          setIsReschedulingVisit(false);
                          setWbVisitReason('');
                          await Promise.all([
                            fetchWorkbenchTicketApi(focusedTicket.id),
                            fetchQueueApi(),
                          ]);
                        }
                      } finally {
                        setIsSavingWbVisit(false);
                      }
                    }}
                    className="px-2.5 py-1 rounded-lg bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white text-xs font-bold"
                  >
                    {isSavingWbVisit ? 'Saving...' : focusedTicket.scheduledDate ? 'Save Reschedule' : 'Set Date'}
                  </button>
                  <button
                    type="button"
                    disabled={isSavingWbVisit}
                    onClick={() => {
                      setIsReschedulingVisit(false);
                      setWbVisitReason('');
                    }}
                    className="px-2 py-1 rounded-lg bg-canvas border border-line text-xs text-ink-subtle hover:text-ink"
                  >
                    Cancel
                  </button>
                </div>
              )}
              <p className="text-xs text-ink-subtle mt-0.5 line-clamp-2 sm:truncate">
                Requested by <strong className="text-ink">{focusedTicket.requestor}</strong> &bull; {focusedTicket.department} ({focusedTicket.companyCode}) &bull; {focusedTicket.locationCode}
              </p>
            </div>
          </div>

          <div
            className={`inline-flex items-center bg-canvas p-1 rounded-xl border border-line shrink-0 ${
              focusedTicket.status === 'RESL' || (focusedTicket.status as string) === 'PVER' || !isOwner
                ? 'opacity-80'
                : ''
            }`}
            title={
              !isOwner
                ? 'Only the assigned technician may edit support mode'
                : focusedTicket.status === 'RESL' || (focusedTicket.status as string) === 'PVER'
                ? 'Mode selector is read-only while awaiting requester approval'
                : undefined
            }
          >
            {(['REM', 'SITE'] as SupportMode[]).map((m) => {
              const isReadOnly =
                !isOwner || focusedTicket.status === 'RESL' || (focusedTicket.status as string) === 'PVER';
              return (
                <button
                  key={m}
                  type="button"
                  disabled={isReadOnly}
                  onClick={async () => {
                    if (isReadOnly) return;
                    await updateTicketMode(focusedTicket.id, m);
                  }}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all duration-150 ${
                    focusedTicket.mode === m
                      ? 'bg-orange-500 text-white shadow-2xs'
                      : isReadOnly
                      ? 'text-ink-faint cursor-not-allowed'
                      : 'text-ink-subtle hover:text-ink press-fx'
                  }`}
                >
                  {m === 'REM' ? 'Remote (REM)' : 'On-Site (SITE)'}
                </button>
              );
            })}
          </div>
        </div>

        {/* CLSD Verified Banner */}
        {focusedTicket.status === 'CLSD' && (
          <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 flex flex-wrap items-center justify-between gap-3 animate-fade-in">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-4 h-4" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-emerald-950 dark:text-emerald-200">
                    Ticket Verified &amp; Confirmed Closed
                  </span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300">
                    Closure Verified
                  </span>
                </div>
                <p className="text-xs text-emerald-800 dark:text-emerald-300 mt-0.5">
                  Verified and signed off by <strong>{focusedTicket.requestor}</strong>
                  {focusedTicket.employeeId ? ` (ID #${focusedTicket.employeeId})` : ''}.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveWorkbenchTicketId(null)}
                className="px-3 py-1.5 rounded-xl bg-surface hover:bg-emerald-100 text-emerald-900 border border-emerald-300 text-xs font-bold inline-flex items-center gap-1.5 transition-colors press-fx"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Return to My Bench</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveView('joblogs')}
                className="px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors press-fx"
              >
                <span>View in My Job Logs</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* RESL Validation Banner */}
        {focusedTicket.status !== 'CLSD' && (focusedTicket.status === 'RESL' || focusedTicket.validationRequested) && (
          <div className="p-3.5 rounded-xl bg-orange-50/80 dark:bg-orange-950/30 border border-orange-200 flex flex-wrap items-center justify-between gap-3 animate-fade-in">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-orange-500 text-white flex items-center justify-center shrink-0">
                <Send className="w-4 h-4" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-bold text-ink">
                    Validation Requested from Requestor
                  </span>
                  <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-orange-100 text-orange-700 border border-orange-300 whitespace-nowrap shrink-0">
                    Awaiting Employee Sign-Off
                  </span>
                </div>
                <p className="text-[11px] text-ink-subtle mt-0.5">
                  Request sent to <strong className="text-ink">{focusedTicket.requestor}</strong>
                  {focusedTicket.employeeId ? ` (${focusedTicket.employeeId})` : ''}.
                </p>
              </div>
            </div>

            {(isOwner || isAdmin) && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="px-3 py-1.5 rounded-lg bg-surface hover:bg-orange-100 text-orange-700 border border-orange-200 text-xs font-bold inline-flex items-center gap-1.5 transition-colors press-fx"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copiedLink ? 'Copied!' : 'Copy Link'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => { void requestValidation(focusedTicket.id); }}
                  className="px-3 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold inline-flex items-center gap-1 transition-colors press-fx"
                >
                  <span>Re-send Validation</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Compact 2-Column Task & Timing Strip */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {isOwner ? (
            <DiagnosedTaskSelector
              ticketId={focusedTicket.id}
              currentTaskCode={focusedTicket.taskCode}
              currentTaskName={focusedTicket.task}
            />
          ) : (
            <div className="px-3.5 py-2 rounded-xl bg-canvas border border-line flex items-center gap-2.5">
              <Tag className="w-4 h-4 text-orange-500 shrink-0" />
              <div className="min-w-0">
                <span className="text-[10px] font-bold uppercase tracking-wider text-ink-faint block">
                  Task Category
                </span>
                <span className="text-xs font-bold text-ink truncate block">
                  {focusedTicket.task} ({focusedTicket.taskCode})
                </span>
              </div>
            </div>
          )}

          <div className="px-3.5 py-2 rounded-xl bg-canvas border border-line flex items-center gap-2.5">
            <Clock className="w-4 h-4 text-orange-500 shrink-0" />
            <div className="min-w-0">
              <span className="text-[10px] font-bold uppercase tracking-wider text-ink-faint block">
                {repairStartedLabel ? 'Repair Started' : 'Accepted • Timing'}
              </span>
              <span className="text-xs font-mono font-bold text-orange-600 truncate block tabular-nums">
                {repairStartedLabel || (focusedTicket.status === 'OPEN' ? 'Not accepted' : 'Ready to start')}
              </span>
              {acceptedLabel && (
                <span className="text-[10px] text-ink-subtle truncate block tabular-nums">
                  Accepted: {acceptedLabel}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Focused 2-Column Bento Repair Workspace (Center Report, Notes & SOP | Right Live Chat) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch relative z-10">
        {/* CENTER COLUMN (7 cols): Original Report, Technician Notes & SOP Checklist */}
        <div className="xl:col-span-7 space-y-4">
          {/* Original Employee Report & Context */}
          <div className="bg-surface border border-line rounded-2xl p-4 shadow-card space-y-2.5 animate-card-in stagger-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-ink-subtle min-w-0 truncate">
                #06 Original Employee Report &amp; Context
              </span>
              <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-md bg-canvas border border-line text-ink-muted shrink-0 whitespace-nowrap">
                {focusedTicket.intakeSource ?? 'PC Kiosk'}
              </span>
            </div>
            <div className="p-3 bg-canvas border border-line rounded-xl text-xs text-ink leading-relaxed space-y-1">
              <div className="font-bold text-ink">
                {focusedTicket.reportedIssue || focusedTicket.task}
              </div>
              <p className="font-medium italic text-ink-subtle">
                &ldquo;{focusedTicket.reportedDetails || focusedTicket.description || 'No description provided by requestor.'}&rdquo;
              </p>
            </div>
            <div className="flex items-center justify-between text-[11px] text-ink-subtle pt-0.5">
              <span>
                Company: <strong className="text-ink">{focusedTicket.company}</strong>
              </span>
              <span>
                Logged by: <strong className="text-ink">{focusedTicket.requestor} {focusedTicket.employeeId ? `[${focusedTicket.employeeId}]` : ''}</strong>
              </span>
            </div>
          </div>

          {/* Technician Notes & Ongoing Findings */}
          <div className="bg-surface border border-line rounded-2xl p-4 space-y-3 shadow-card animate-card-in stagger-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-1 h-4 rounded-full bg-orange-500" />
                <span className="text-xs font-bold uppercase tracking-wider text-ink">
                  Technician Notes &amp; Observations
                </span>
                {!isOwner && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-canvas text-ink-subtle border border-line">
                    Assigned to {focusedTicket.workedBy || 'another technician'}
                  </span>
                )}
              </div>
              <span className="text-[11px] text-ink-faint font-medium hidden sm:inline">
                Save progress notes
              </span>
            </div>

            {focusedTicket.technicianDiagnosis && (
              <div className="p-3 rounded-xl bg-orange-50/50 dark:bg-orange-950/25 border border-orange-200/70 space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-bold text-ink inline-flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5 text-orange-600" />
                    Saved Diagnostic Observation
                  </span>
                  <span className="text-[10px] font-mono font-medium text-orange-700 bg-orange-100/70 px-2 py-0.5 rounded">
                    {focusedTicket.workedBy ? `Logged by ${focusedTicket.workedBy}` : 'Saved Note'}
                  </span>
                </div>
                <p className="text-xs text-ink font-medium leading-relaxed whitespace-pre-wrap bg-surface/90 p-2.5 rounded-lg border border-orange-100">
                  {focusedTicket.technicianDiagnosis}
                </p>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2">
              <textarea
                rows={2}
                value={diagnosisDraft}
                readOnly={!isOwner}
                disabled={!isOwner}
                onChange={(e) => setDiagnosisDraft(e.target.value)}
                placeholder={
                  !isOwner
                    ? `Assigned to ${focusedTicket.workedBy || 'another technician'} (Read-Only)`
                    : 'Leave technician notes here once in progress or pending (e.g. Diagnosed thermal print head failure. Waiting for replacement part or customer AnyDesk confirmation)...'
                }
                className="flex-1 px-3 py-2 bg-canvas border border-line rounded-xl text-xs text-ink focus:outline-none focus:border-orange-500 resize-none leading-relaxed disabled:opacity-60"
              />
              {isOwner && (
                <button
                  type="button"
                  disabled={isSavingDiagnosis}
                  onClick={handleSaveDiagnosis}
                  className="px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-2xs transition-colors press-fx sm:self-end shrink-0"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{isSavingDiagnosis ? 'Saving...' : 'Save Note'}</span>
                </button>
              )}
            </div>
          </div>

          {/* SOP Checklist & Saved Repair Guides */}
          <TicketChecklistSection
            ticketId={focusedTicket.id}
            ticketStatus={isOwner ? focusedTicket.status : ('CLSD' as TicketStatus)}
            ticketTaskCode={focusedTicket.taskCode}
            assignedTechId={focusedTicket.workedById ?? focusedTicket.assigned_tech_id}
            compact
          />
        </div>

        {/* RIGHT COLUMN (5 cols): Two-Way Live Chat with Employee */}
        <div className="xl:col-span-5 flex flex-col">
          <div className="bg-surface border border-line rounded-2xl p-4 shadow-card flex-1 flex flex-col justify-between gap-3 animate-card-in stagger-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-line-subtle">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-7 h-7 rounded-lg bg-orange-500/15 text-orange-600 flex items-center justify-center shrink-0">
                  <MessageSquare className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-xs font-bold text-ink truncate">
                    Live Chat — {focusedTicket.requestor}
                  </h3>
                  <p className="text-[11px] text-ink-subtle truncate">
                    Syncs with employee &ldquo;My Tickets&rdquo;
                  </p>
                </div>
              </div>
              <span className="text-[11px] font-mono font-bold px-2.5 py-0.5 rounded-full bg-orange-500 text-white tabular-nums shrink-0">
                {messages.length} {messages.length === 1 ? 'Message' : 'Messages'}
              </span>
            </div>

            {/* Tall Scrollable Chat Feed */}
            <div className="flex-1 min-h-[260px] max-h-[420px] bg-canvas/70 border border-line rounded-xl p-3.5 space-y-3 overflow-y-auto">
              {messages.length === 0 ? (
                <div className="h-full min-h-[220px] flex flex-col items-center justify-center text-center space-y-1.5 text-ink-subtle">
                  <MessageSquare className="w-6 h-6 text-ink-faint" />
                  <p className="text-xs font-bold text-ink">
                    No messages yet with {focusedTicket.requestor}
                  </p>
                  <p className="text-[11px] max-w-[220px]">
                    Click a quick reply below or type to ask for AnyDesk ID / booth status.
                  </p>
                </div>
              ) : (
                messages.map((msg) => {
                  const isIT = msg.senderRole === 'it';
                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${isIT ? 'items-end' : 'items-start'}`}
                    >
                      <div className="flex items-center gap-1.5 text-[10px] text-ink-faint mb-1 px-1">
                        <span className="font-bold text-ink-muted">{msg.senderName}</span>
                        <span
                          className={`px-1.5 py-0.2 rounded text-[9px] font-bold ${
                            isIT ? 'bg-orange-50 text-orange-600' : 'bg-emerald-50 text-emerald-700'
                          }`}
                        >
                          {isIT ? 'IT Support' : 'Employee'}
                        </span>
                        <span className="font-mono">• {msg.timestamp}</span>
                      </div>
                      <div
                        className={`px-3.5 py-2 rounded-2xl text-xs max-w-[85%] leading-relaxed shadow-2xs ${
                          isIT
                            ? 'bg-orange-500 text-white rounded-br-xs'
                            : 'bg-surface border border-line text-ink rounded-bl-xs'
                        }`}
                      >
                        {msg.message}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Quick Reply Chips + Orange-Focused Composer */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-ink-faint mr-0.5">
                  Quick:
                </span>
                {WORKBENCH_QUICK_REPLIES.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    disabled={!isOwner}
                    onClick={() => handleQuickReply(preset)}
                    className="text-[11px] px-2.5 py-1 rounded-xl bg-canvas hover:bg-orange-50 disabled:opacity-40 disabled:cursor-not-allowed text-ink-subtle hover:text-orange-600 border border-line transition-colors press-fx text-left"
                  >
                    + {preset}
                  </button>
                ))}
              </div>

              <form onSubmit={handleSendWorkbenchChat} className="w-full flex items-center gap-2">
                <input
                  ref={composerInputRef}
                  type="text"
                  disabled={!isOwner}
                  value={chatDraft}
                  onChange={(e) => setChatDraft(e.target.value)}
                  placeholder={
                    !isOwner
                      ? `Chat input is restricted to assigned technician (${focusedTicket.workedBy || 'Assigned'})`
                      : `Message ${focusedTicket.requestor} (${focusedTicket.location})...`
                  }
                  className={`flex-1 min-w-0 px-3.5 py-2 bg-canvas border rounded-xl text-xs text-ink placeholder:text-ink-faint focus:outline-none transition-all duration-150 disabled:opacity-60 ${
                    quickReplyPulse
                      ? 'border-orange-500 ring-2 ring-orange-400/60'
                      : 'border-line focus:border-orange-500'
                  }`}
                />
                <button
                  type="submit"
                  disabled={!isOwner || !chatDraft.trim()}
                  className="px-3.5 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 disabled:opacity-40 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-2xs transition-colors press-fx shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Send Message</span>
                  <span className="sm:hidden">Send</span>
                </button>
              </form>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
