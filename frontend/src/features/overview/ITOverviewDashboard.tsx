// @spec UI-OVERVIEW-01: Light Mode Bento Dashboard, GitHub Activity Heatmap & Right Operations Rail
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import {
  Wrench,
  CheckCircle2,
  ArrowRight,
  CalendarDays,
  Inbox,
  BookOpen,
  Plus,
  MapPin,
  Search,
  Clock,
  Activity,
  ExternalLink,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { directoryApi, ticketsApi, type IncompleteSummaryOut } from '../../api/client';
import { StatusBadge } from '../../components/common/StatusBadge';
import { IncompleteCredentialsBanner } from '../../components/common/IncompleteCredentialsBanner';
import { ActivityHeatmapCard } from './components/ActivityHeatmapCard';
import { IncompleteCredentialsDrawer } from './components/IncompleteCredentialsDrawer';
import { getAvailabilityMeta } from '../../utils/availability';
import { hasPermission } from '../../utils/permissions';
import { mapStaffTicket } from '../../utils/mapStaffTicket';
import { formatDurationHMS } from '../../utils/timeFormat';
import type { Ticket } from '../../types/ticket';

const MONTH_NAMES = [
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

export const ITOverviewDashboard: React.FC = () => {
  const currentUser = useAppStore((state) => state.currentUser);
  const tickets = useAppStore((state) => state.tickets);
  const savedRepairNotes = useAppStore((state) => state.savedRepairNotes);
  const fetchSavedRepairNotes = useAppStore((state) => state.fetchSavedRepairNotes);
  const setSelectedTicketId = useAppStore((state) => state.setSelectedTicketId);
  const setActiveView = useAppStore((state) => state.setActiveView);
  const setQuickIntakeOpen = useAppStore((state) => state.setQuickIntakeOpen);
  const fetchQueueApi = useAppStore((state) => state.fetchQueueApi);
  const activeOfficeLocationCode = useAppStore((state) => state.activeOfficeLocationCode) || 'CMA';
  const kpis = useAppStore((state) => state.kpis);
  const fetchKPIsApi = useAppStore((state) => state.fetchKPIsApi);

  const [chartGranularity, setChartGranularity] = useState<'monthly' | 'total'>('monthly');
  const [kpiPreset, setKpiPreset] = useState<'all' | 'today' | 'week' | 'month' | 'custom'>('all');
  const [kpiDateFrom, setKpiDateFrom] = useState('');
  const [kpiDateTo, setKpiDateTo] = useState('');
  const [recentQuery, setRecentQuery] = useState('');
  const [recentStatusFilter, setRecentStatusFilter] = useState<'ALL' | 'OPEN' | 'PROG' | 'RESL' | 'CLSD'>('ALL');
  const [incompleteSummary, setIncompleteSummary] = useState<IncompleteSummaryOut | null>(null);
  const [isCredentialsDrawerOpen, setCredentialsDrawerOpen] = useState(false);
  const [closedHistory, setClosedHistory] = useState<Ticket[]>([]);

  const techName = currentUser?.name ?? '';
  const canManageCredentials =
    currentUser?.role === 'it' || currentUser?.role === 'supervisor' || currentUser?.role === 'admin';

  const loadIncompleteSummary = useCallback(async () => {
    if (!canManageCredentials || !directoryApi.getIncompleteSummary) {
      setIncompleteSummary(null);
      return;
    }
    try {
      const summary = await directoryApi.getIncompleteSummary();
      if (summary && typeof summary.missing_email_employees === 'number') {
        setIncompleteSummary(summary);
      }
    } catch {
      // Non-fatal in background dashboard load
    }
  }, [canManageCredentials]);

  useEffect(() => {
    fetchSavedRepairNotes();
  }, [fetchSavedRepairNotes]);

  useEffect(() => {
    fetchQueueApi();
    fetchKPIsApi();
    loadIncompleteSummary();
    useAppStore.getState().fetchITMembers?.();
    useAppStore.getState().fetchDictionaries?.();
  }, [fetchQueueApi, fetchKPIsApi, loadIncompleteSummary]);

  useEffect(() => {
    let cancelled = false;
    if (!currentUser?.id || !ticketsApi?.getHistory) {
      setClosedHistory([]);
      return;
    }
    (async () => {
      try {
        if (!useAppStore.getState().serverDictionaries) {
          await useAppStore.getState().fetchDictionaries?.();
        }
        // shortcut: single-page cap (2000) for one technician's CLSD rows; paginate if exceeded
        const rows = await ticketsApi.getHistory({
          technician_id: currentUser.id,
          status: 'CLSD',
          limit: 2000,
        });
        if (cancelled || !Array.isArray(rows)) return;
        const dicts = useAppStore.getState().serverDictionaries;
        const staff = useAppStore.getState().itTeamMembers || [];
        setClosedHistory(
          rows.map((row) =>
            mapStaffTicket(
              row,
              dicts,
              staff.find((m) => m.id === row.assigned_tech_id)?.name
            )
          )
        );
      } catch {
        // Non-fatal in background dashboard load
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [currentUser?.id]);

  const mergedTickets = useMemo(() => {
    if (closedHistory.length === 0) return tickets;
    const seen = new Set(tickets.map((t) => t.id));
    return [...tickets, ...closedHistory.filter((t) => !seen.has(t.id))];
  }, [tickets, closedHistory]);

  const myTickets = useMemo(() => {
    return mergedTickets.filter(
      (t) =>
        (currentUser?.id &&
          (t.assigned_tech_id === currentUser.id ||
            t.workedById === currentUser.id ||
            t.collaborator_ids?.includes(currentUser.id))) ||
        (techName && t.workedBy === techName)
    );
  }, [mergedTickets, currentUser?.id, techName]);

  const kpiDateBounds = useMemo(() => {
    const manilaNow = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Manila',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    if (kpiPreset === 'all') return { from: '', to: '' };
    if (kpiPreset === 'today') return { from: manilaNow, to: manilaNow };
    if (kpiPreset === 'month') {
      return { from: `${manilaNow.slice(0, 7)}-01`, to: manilaNow };
    }
    if (kpiPreset === 'week') {
      const [y, m, d] = manilaNow.split('-').map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
      const dayOfWeek = (dt.getUTCDay() + 6) % 7; // Monday = 0
      dt.setUTCDate(dt.getUTCDate() - dayOfWeek);
      const weekStart = dt.toISOString().slice(0, 10);
      return { from: weekStart, to: manilaNow };
    }
    return { from: kpiDateFrom, to: kpiDateTo };
  }, [kpiPreset, kpiDateFrom, kpiDateTo]);

  const scopedMyTickets = useMemo(() => {
    const { from, to } = kpiDateBounds;
    if (!from && !to) return myTickets;
    return myTickets.filter((t) => {
      const raw = (t.dateFinished || t.dateStarted || '').slice(0, 10);
      if (!raw) return false;
      if (from && raw < from) return false;
      if (to && raw > to) return false;
      return true;
    });
  }, [myTickets, kpiDateBounds]);

  const myActiveRepairs = myTickets.filter((t) => t.status === 'PROG');
  const myResolvedCount = scopedMyTickets.filter((t) => t.status === 'RESL' || t.status === 'CLSD').length;
  const openPoolCount = tickets.filter((t) => t.status === 'OPEN').length;
  const activeProgFleetCount = tickets.filter((t) => t.status === 'PROG').length;

  const resolvedWithDuration = scopedMyTickets.filter(
    (t) => (t.status === 'RESL' || t.status === 'CLSD') && typeof t.duration === 'number' && t.duration > 0
  );
  const avgDurationHrs =
    resolvedWithDuration.length > 0
      ? resolvedWithDuration.reduce((acc, t) => acc + (t.duration || 0), 0) / resolvedWithDuration.length
      : null;
  const avgDurationMinutes = avgDurationHrs !== null ? formatDurationHMS(avgDurationHrs) : '0s';

  // Dynamic Mode breakdown from actual authorized tickets
  const modeCounts = useMemo(() => {
    let remote = 0;
    let onsite = 0;
    let other = 0;
    scopedMyTickets.forEach((t) => {
      const m = t.mode?.toLowerCase() || '';
      if (m.includes('rem') || m.includes('remote') || m.includes('anydesk')) {
        remote++;
      } else if (m.includes('site') || m.includes('on-site') || m.includes('onsite')) {
        onsite++;
      } else {
        other++;
      }
    });
    return { remote, onsite, other, total: scopedMyTickets.length };
  }, [scopedMyTickets]);

  // Real monthly output trend for 2026 aggregated from authorized tickets
  const monthlyOutputTrendData = useMemo(() => {
    const months = MONTH_NAMES.map((month) => ({
      month,
      resolved: 0,
      remote: 0,
      onsite: 0,
    }));

    const targetYear = String(new Date().getFullYear());
    scopedMyTickets.forEach((t) => {
      if (t.status !== 'RESL' && t.status !== 'CLSD') return;
      const dateStr = t.dateFinished || t.dateStarted || (t as any).created_at || '';
      if (dateStr && !String(dateStr).startsWith(targetYear)) return;

      let monthIdx = -1;
      if (t.month) {
        const lower = t.month.toLowerCase();
        const shortMonths = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
        monthIdx = shortMonths.findIndex((m) => lower.includes(m));
      }
      if (monthIdx === -1 && t.dateFinished) {
        const d = new Date(t.dateFinished);
        if (!isNaN(d.getTime())) monthIdx = d.getMonth();
      }
      if (monthIdx === -1 && t.dateStarted) {
        const d = new Date(t.dateStarted);
        if (!isNaN(d.getTime())) monthIdx = d.getMonth();
      }
      if (monthIdx === -1 && (t as any).created_at) {
        const d = new Date((t as any).created_at);
        if (!isNaN(d.getTime())) monthIdx = d.getMonth();
      }

      if (monthIdx >= 0 && monthIdx < 12) {
        const m = (t.mode || '').toLowerCase();
        const isRemote = m.includes('rem') || m.includes('remote') || m.includes('anydesk');
        if (isRemote) {
          months[monthIdx].remote += 1;
        } else {
          months[monthIdx].onsite += 1;
        }
        months[monthIdx].resolved += 1;
      }
    });

    return months;
  }, [scopedMyTickets]);

  const totalResolvedInYear = useMemo(
    () => monthlyOutputTrendData.reduce((acc, curr) => acc + curr.resolved, 0),
    [monthlyOutputTrendData]
  );

  const currentMonthIdx = new Date().getMonth();
  const currentMonthName = MONTH_NAMES[currentMonthIdx] || 'Nov';

  const momResolution = useMemo(() => {
    const currentMonthVal = monthlyOutputTrendData[currentMonthIdx]?.resolved || 0;
    const prevMonthVal = currentMonthIdx > 0 ? monthlyOutputTrendData[currentMonthIdx - 1]?.resolved || 0 : 0;
    if (currentMonthVal === 0 && prevMonthVal === 0) {
      return { label: '0% vs last mo', isPositive: false, hasData: false };
    }
    if (prevMonthVal === 0) {
      return { label: `+${currentMonthVal} new this mo`, isPositive: true, hasData: true };
    }
    const diff = Math.round(((currentMonthVal - prevMonthVal) / prevMonthVal) * 100);
    return {
      label: `${diff >= 0 ? '+' : ''}${diff}% vs last mo`,
      isPositive: diff >= 0,
      hasData: true,
    };
  }, [monthlyOutputTrendData, currentMonthIdx]);

  const speedMetric = useMemo(() => {
    if (avgDurationHrs === null || resolvedWithDuration.length === 0) {
      return {
        label: 'Target <45m',
        sub: 'no closed repairs',
        hasData: false,
      };
    }
    const mins = Math.round(avgDurationHrs * 60);
    const diff = 45 - mins;
    return {
      label: diff >= 0 ? `${diff}m faster vs SLA` : `+${Math.abs(diff)}m over SLA`,
      sub: 'vs 45 min target',
      hasData: true,
    };
  }, [avgDurationHrs, resolvedWithDuration.length]);

  const signOffMetric = useMemo(() => {
    const closedOrResl = scopedMyTickets.filter((t) => t.status === 'RESL' || t.status === 'CLSD');
    if (closedOrResl.length === 0) {
      return {
        rateStr: '0.0%',
        label: 'Awaiting sign-offs',
        hasData: false,
        signedOffCount: 0,
      };
    }
    const signedOff = closedOrResl.filter((t) => t.status === 'CLSD' || Boolean(t.userConfirmedAt));
    const pct = Math.round((signedOff.length / closedOrResl.length) * 1000) / 10;
    return {
      rateStr: `${pct.toFixed(1)}%`,
      label: `${signedOff.length}/${closedOrResl.length} confirmed`,
      hasData: true,
      signedOffCount: signedOff.length,
    };
  }, [scopedMyTickets]);

  const totalFleetFromTickets = tickets.length;
  const completedFleetFromTickets = tickets.filter(
    (t) => t.status === 'RESL' || t.status === 'CLSD'
  ).length;
  const totalCount = kpis?.total_tickets ?? totalFleetFromTickets;
  const completedCount = kpis?.completed ?? completedFleetFromTickets;
  const resolutionPercentage =
    totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  // Dynamic top active hubs from live ticket feed
  const hubOpenCounts = useMemo(() => {
    const map = new Map<string, number>();
    tickets.forEach((t) => {
      if (t.status === 'CLSD') return;
      const code = t.locationCode || 'HUB';
      map.set(code, (map.get(code) || 0) + 1);
    });
    return Array.from(map.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3);
  }, [tickets]);

  // Recent Activities filtered list
  const recentActivities = useMemo(() => {
    const q = recentQuery.trim().toLowerCase();
    return mergedTickets
      .filter((t) => {
        if (recentStatusFilter !== 'ALL' && t.status !== recentStatusFilter) return false;
        if (!q) return true;
        return (
          t.ticketCode.toLowerCase().includes(q) ||
          t.task.toLowerCase().includes(q) ||
          (t.locationCode || '').toLowerCase().includes(q) ||
          (t.requestor || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 6);
  }, [mergedTickets, recentQuery, recentStatusFilter]);

  const remotePct = modeCounts.total > 0 ? Math.round((modeCounts.remote / modeCounts.total) * 100) : 0;
  const onsitePct = modeCounts.total > 0 ? Math.round((modeCounts.onsite / modeCounts.total) * 100) : 0;
  const targetMonthlyCap = 40;
  const targetPct = Math.min(100, Math.round((myResolvedCount / targetMonthlyCap) * 100));
  const availMeta = getAvailabilityMeta(currentUser?.availabilityStatus);
  const canViewTickets = hasPermission(currentUser, 'tickets:view');
  const canViewTerminals = hasPermission(currentUser, 'terminals:view');
  const canManageTeam = hasPermission(currentUser, 'team:manage');

  return (
    <div className="space-y-5 pb-8">
      {canManageCredentials && (
        <IncompleteCredentialsBanner
          summary={incompleteSummary}
          canManageTeam={canManageTeam}
          onCompleteEmails={() => setCredentialsDrawerOpen(true)}
          onReviewUnlinked={() => setActiveView('joblogs')}
          onReviewNonEmployees={() => setActiveView('team')}
        />
      )}

      {/* Upper 2-Zone Desktop Layout: 8-Col Main Content + 4-Col Right Operations Rail (aligned bottoms) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        {/* LEFT MAIN CONTENT AREA (8 Columns) */}
        <div className="xl:col-span-8 flex flex-col gap-5">
          {/* Personal KPI Date Filter Bar */}
          <div className="bg-white border border-line rounded-2xl px-4 py-2.5 shadow-card flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 text-xs font-bold text-ink">
              <CalendarDays className="w-4 h-4 text-orange-500" />
              <span>Personal KPI Range</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['all', 'All Time'],
                  ['today', 'Today'],
                  ['week', 'This Week'],
                  ['month', 'This Month'],
                  ['custom', 'Custom'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setKpiPreset(key)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                    kpiPreset === key
                      ? 'bg-orange-500 text-white shadow-xs'
                      : 'bg-canvas text-ink-subtle hover:text-ink border border-line'
                  }`}
                >
                  {label}
                </button>
              ))}
              {kpiPreset === 'custom' && (
                <div className="flex items-center gap-1.5 ml-1">
                  <input
                    type="date"
                    aria-label="Personal KPI from date"
                    value={kpiDateFrom}
                    onChange={(e) => setKpiDateFrom(e.target.value)}
                    className="px-2 py-1 rounded-lg bg-canvas border border-line text-[11px] text-ink"
                  />
                  <span className="text-[11px] text-ink-subtle">to</span>
                  <input
                    type="date"
                    aria-label="Personal KPI to date"
                    value={kpiDateTo}
                    onChange={(e) => setKpiDateTo(e.target.value)}
                    className="px-2 py-1 rounded-lg bg-canvas border border-line text-[11px] text-ink"
                  />
                </div>
              )}
            </div>
          </div>

          {/* ROW 1: 3 Hero KPI Cards (1 Orange Gradient Focal Card + 2 Crisp Surface Cards) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {/* KPI 1: Hero Orange Gradient Focal Card */}
            <div className="rounded-2xl bg-gradient-to-br from-orange-500 to-orange-600 text-white p-5 shadow-md relative overflow-hidden flex flex-col justify-between min-h-[146px] animate-card-in stagger-1 card-hover-lift">
              <div className="w-28 h-28 rounded-full bg-white/10 absolute -right-8 -bottom-8 pointer-events-none" />
              <div className="relative z-10 flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-orange-100">
                    Resolved Output ({kpiPreset === 'all' ? currentMonthName : kpiPreset === 'today' ? 'Today' : kpiPreset === 'week' ? 'This Week' : kpiPreset === 'month' ? 'This Month' : 'Custom'})
                  </p>
                  <h3 className="text-2xl sm:text-3xl font-extrabold mt-1 tabular-nums tracking-tight">
                    {myResolvedCount} Tickets
                  </h3>
                </div>
                <div className="w-9 h-9 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-4 h-4 text-white" />
                </div>
              </div>
              <div className="relative z-10 flex items-center justify-between pt-3 mt-2 border-t border-white/15">
                <span className="px-2 py-0.5 rounded-full bg-black/20 text-[11px] font-bold text-orange-50 tabular-nums">
                  {momResolution.label}
                </span>
                <button
                  type="button"
                  onClick={() => setActiveView('joblogs')}
                  className="text-xs font-bold text-white hover:text-orange-100 inline-flex items-center gap-1 press-fx"
                >
                  <span>View breakdown</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* KPI 2: Active Bench Repairs */}
            <div className="bg-white border border-line rounded-2xl p-5 shadow-card flex flex-col justify-between min-h-[146px] animate-card-in stagger-2 card-hover-lift">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-ink-subtle">
                    Active Bench Repairs
                  </p>
                  <h3 className="text-2xl sm:text-3xl font-extrabold text-ink mt-1 tabular-nums tracking-tight">
                    {myActiveRepairs.length} <span className="text-base font-bold text-ink-muted">Active</span>
                  </h3>
                </div>
                <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200/70 text-indigo-600 flex items-center justify-center shrink-0">
                  <Wrench className="w-4 h-4" />
                </div>
              </div>
              <div className="flex items-center justify-between pt-3 mt-2 border-t border-line-subtle">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-subtle tabular-nums">
                  <span className="w-2 h-2 rounded-full bg-indigo-600 animate-pulse" />
                  {openPoolCount} in open pool
                </span>
                <button
                  type="button"
                  onClick={() => setActiveView('workbench')}
                  className="text-xs font-bold text-orange-600 hover:text-orange-700 inline-flex items-center gap-1 press-fx"
                >
                  <span>Open workbench</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* KPI 3: Avg. Repair Speed & Sign-Off */}
            <div className="bg-white border border-line rounded-2xl p-5 shadow-card flex flex-col justify-between min-h-[146px] animate-card-in stagger-3 card-hover-lift">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-ink-subtle">
                    Avg. Repair Speed
                  </p>
                  <h3 className="text-2xl sm:text-3xl font-extrabold text-ink mt-1 tabular-nums tracking-tight">
                    {avgDurationMinutes}
                  </h3>
                </div>
                <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200/70 text-emerald-600 flex items-center justify-center shrink-0">
                  <Clock className="w-4 h-4" />
                </div>
              </div>
              <div className="flex items-center justify-between pt-3 mt-2 border-t border-line-subtle gap-1">
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums ${
                    speedMetric.hasData
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400'
                      : 'bg-canvas text-ink-subtle'
                  }`}
                >
                  {speedMetric.label}
                </span>
                {canViewTickets ? (
                  <button
                    type="button"
                    onClick={() => setActiveView('tickets')}
                    className="text-xs font-bold text-ink-muted hover:text-orange-600 inline-flex items-center gap-1 press-fx shrink-0"
                  >
                    <span>Sign-off {signOffMetric.rateStr}</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                ) : (
                  <span className="text-xs font-bold text-ink-muted shrink-0">
                    Sign-off {signOffMetric.rateStr}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* ROW 2: My Claimed Queue (Redesigned v3 2x2 Sub-Cards Grid) */}
          <div className="bg-white border border-line rounded-2xl p-5 shadow-card space-y-3.5 animate-card-in stagger-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-1 h-4 rounded-full bg-orange-500" />
                <h3 className="text-sm font-bold text-ink">My Claimed Queue</h3>
                <span className="text-[11px] font-bold text-orange-600 bg-orange-50 dark:bg-orange-950/40 border border-orange-200/70 px-2 py-0.5 rounded-full tabular-nums">
                  {myTickets.length} Assigned
                </span>
              </div>

              <div className="flex items-center gap-2">
                {myTickets.length > 4 && (
                  <button
                    type="button"
                    onClick={() => setActiveView('workbench')}
                    className="text-xs font-bold text-ink-subtle hover:text-orange-600 px-2.5 py-1 rounded-xl hover:bg-canvas transition-colors press-fx"
                  >
                    +{myTickets.length - 4} more &rarr;
                  </button>
                )}
                {canViewTickets && (
                  <button
                    type="button"
                    onClick={() => setActiveView('tickets')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold shadow-2xs transition-colors press-fx"
                  >
                    <Inbox className="w-3.5 h-3.5" />
                    <span>Open Pool ({openPoolCount})</span>
                  </button>
                )}
              </div>
            </div>

            {myTickets.length === 0 ? (
              <div className="py-6 text-center rounded-xl bg-canvas/70 border border-dashed border-line-dark">
                <Inbox className="w-6 h-6 mx-auto mb-1.5 text-ink-faint" />
                <p className="text-xs font-semibold text-ink-muted">No active claimed tickets</p>
                <p className="text-[11px] text-ink-subtle mt-0.5">
                  Claimed tickets from Active Tickets appear here for quick access.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {myTickets.slice(0, 4).map((t) => (
                  <div
                    key={t.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelectedTicketId(t.id)}
                    onKeyDown={(e) => {
                      if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                        e.preventDefault();
                        setSelectedTicketId(t.id);
                      }
                    }}
                    className="p-3.5 rounded-xl bg-surface hover:bg-orange-50/40 dark:hover:bg-zinc-800/60 border border-line hover:border-orange-300 cursor-pointer flex flex-col justify-between gap-2.5 group shadow-2xs card-hover-lift focus:outline-none focus:ring-2 focus:ring-orange-500/40"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-lg bg-canvas border border-line text-ink group-hover:bg-orange-500 group-hover:text-white group-hover:border-orange-500 transition-colors shrink-0 whitespace-nowrap">
                          {t.ticketCode}
                        </span>
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-canvas text-ink-subtle truncate">
                          {t.locationCode || t.location}
                        </span>
                      </div>
                      <StatusBadge status={t.status} size="sm" />
                    </div>

                    <p className="text-xs font-bold text-ink group-hover:text-orange-600 transition-colors line-clamp-1">
                      {t.task}
                    </p>

                    <div className="flex items-center justify-between text-[11px] text-ink-subtle gap-2 pt-1.5 border-t border-line-subtle">
                      <span className="truncate flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-orange-400 shrink-0" />
                        {t.requestor}
                        {t.mode ? ` • ${t.mode}` : ''}
                      </span>
                      <ExternalLink className="w-3 h-3 text-ink-faint group-hover:text-orange-600 shrink-0" />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* ROW 3: Resolution Volume / Monthly Output Trend (2026) — preserves test grid contract */}
          <div className="grid grid-cols-12 gap-5 items-stretch">
            <div className="col-span-12 xl:col-span-12">
              <div className="bg-white border border-line rounded-2xl p-5 shadow-card flex flex-col justify-between h-full space-y-4 animate-card-in stagger-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <span className="w-1 h-4 rounded-full bg-orange-500" />
                    <div>
                      <h3 className="text-sm font-bold text-ink">
                        My Monthly Output Trend ({new Date().getFullYear()})
                      </h3>
                      <p className="text-[11px] text-ink-subtle">
                        <span className="font-bold text-ink tabular-nums">{totalResolvedInYear} Total</span> resolved terminal tickets split by mode
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <span className="flex items-center gap-1.5 font-medium text-ink">
                      <span className="w-2.5 h-2.5 rounded-full bg-orange-500" />
                      Remote AnyDesk
                    </span>
                    <span className="flex items-center gap-1.5 font-medium text-ink">
                      <span className="w-2.5 h-2.5 rounded-full bg-orange-300" />
                      On-Site
                    </span>
                    <div className="inline-flex items-center p-0.5 rounded-xl bg-canvas border border-line text-[11px] font-semibold">
                      <button
                        type="button"
                        onClick={() => setChartGranularity('monthly')}
                        className={`px-2.5 py-1 rounded-lg transition-all duration-150 ${
                          chartGranularity === 'monthly'
                            ? 'bg-orange-500 text-white shadow-2xs'
                            : 'text-ink-subtle hover:text-ink'
                        }`}
                      >
                        Split Mode
                      </button>
                      <button
                        type="button"
                        onClick={() => setChartGranularity('total')}
                        className={`px-2.5 py-1 rounded-lg transition-all duration-150 ${
                          chartGranularity === 'total'
                            ? 'bg-orange-500 text-white shadow-2xs'
                            : 'text-ink-subtle hover:text-ink'
                        }`}
                      >
                        Combined
                      </button>
                    </div>
                  </div>
                </div>

                {totalResolvedInYear === 0 ? (
                  <div className="h-56 w-full flex flex-col items-center justify-center text-center p-6 bg-canvas/70 rounded-xl border border-dashed border-line-dark">
                    <Inbox className="w-8 h-8 text-ink-faint mb-2" />
                    <p className="text-xs font-semibold text-ink-muted">
                      No ticket resolution activity recorded for {new Date().getFullYear()}
                    </p>
                    <p className="text-[11px] text-ink-subtle mt-0.5">
                      Resolved Remote and On-Site tickets will appear in this trend breakdown.
                    </p>
                  </div>
                ) : (
                  <div className="h-56 w-full pt-2">
                    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                      <BarChart
                        data={monthlyOutputTrendData}
                        margin={{ top: 8, right: 8, left: -20, bottom: 0 }}
                        barGap={3}
                      >
                        <CartesianGrid
                          strokeDasharray="3 3"
                          vertical={false}
                          stroke="#DFE4EC"
                        />
                        <XAxis
                          dataKey="month"
                          tickLine={false}
                          axisLine={false}
                          tick={{ fontSize: 11, fill: '#475569' }}
                        />
                        <YAxis
                          tickLine={false}
                          axisLine={false}
                          tick={{ fontSize: 11, fill: '#475569' }}
                          allowDecimals={false}
                        />
                        <Tooltip
                          cursor={{ fill: 'rgba(249, 115, 22, 0.08)' }}
                          contentStyle={{
                            backgroundColor: '#18181B',
                            borderRadius: '10px',
                            border: 'none',
                            color: '#FFF',
                            fontSize: '11px',
                          }}
                        />
                        {chartGranularity === 'monthly' ? (
                          <>
                            <Bar
                              dataKey="remote"
                              name="Remote AnyDesk"
                              fill="#F97316"
                              radius={[6, 6, 0, 0]}
                              maxBarSize={24}
                            />
                            <Bar
                              dataKey="onsite"
                              name="On-Site"
                              fill="#FDBA74"
                              radius={[6, 6, 0, 0]}
                              maxBarSize={24}
                            />
                          </>
                        ) : (
                          <Bar
                            dataKey="resolved"
                            name="Total Resolved"
                            fill="#F97316"
                            radius={[6, 6, 0, 0]}
                            maxBarSize={32}
                          />
                        )}
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* ROW 4: Recent Activities Table (Aligned with Right Rail's Saved Repair Notes) */}
          <div className="bg-white border border-line rounded-2xl p-5 shadow-card space-y-3.5 animate-card-in stagger-5 flex-1 flex flex-col justify-between">
            <div className="space-y-3.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="w-1 h-4 rounded-full bg-orange-500" />
                  <h3 className="text-sm font-bold text-ink">Recent Activities</h3>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-ink-faint absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={recentQuery}
                      onChange={(e) => setRecentQuery(e.target.value)}
                      placeholder="Search activities..."
                      className="pl-8 pr-3 py-1.5 rounded-xl bg-canvas border border-line text-xs text-ink placeholder:text-ink-faint focus:outline-none focus:border-orange-500 w-44 sm:w-52"
                    />
                  </div>
                  <select
                    aria-label="Filter recent activity status"
                    value={recentStatusFilter}
                    onChange={(e) => setRecentStatusFilter(e.target.value as any)}
                    className="px-2.5 py-1.5 rounded-xl bg-canvas border border-line text-xs font-semibold text-ink focus:outline-none focus:border-orange-500"
                  >
                    <option value="ALL">All Status</option>
                    <option value="OPEN">Open</option>
                    <option value="PROG">In Progress</option>
                    <option value="RESL">Resolved</option>
                    <option value="CLSD">Closed</option>
                  </select>
                </div>
              </div>

              {recentActivities.length === 0 ? (
                <div className="py-6 text-center text-xs text-ink-subtle bg-canvas/60 rounded-xl border border-dashed border-line">
                  No matching ticket activity found.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-line text-[10px] font-bold uppercase tracking-wider text-ink-faint">
                        <th className="py-2 pr-3">Ticket</th>
                        <th className="py-2 px-3">Issue / Task</th>
                        <th className="py-2 px-3">Location Hub</th>
                        <th className="py-2 px-3">Assignee</th>
                        <th className="py-2 pl-3 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line-subtle">
                      {recentActivities.map((t) => (
                        <tr
                          key={t.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => setSelectedTicketId(t.id)}
                          onKeyDown={(e) => {
                            if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                              e.preventDefault();
                              setSelectedTicketId(t.id);
                            }
                          }}
                          className="hover:bg-canvas/70 cursor-pointer transition-colors group focus:outline-none focus:bg-orange-50/40"
                        >
                          <td className="py-2.5 pr-3 font-mono font-bold text-ink whitespace-nowrap">
                            {t.ticketCode}
                          </td>
                          <td className="py-2.5 px-3 font-semibold text-ink group-hover:text-orange-600 transition-colors max-w-[260px] truncate">
                            {t.task}
                          </td>
                          <td className="py-2.5 px-3 text-ink-subtle whitespace-nowrap">
                            {t.locationCode || t.location}
                          </td>
                          <td className="py-2.5 px-3 text-ink-subtle whitespace-nowrap">
                            {t.workedBy || 'Unassigned'}
                          </td>
                          <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                            <StatusBadge status={t.status} size="sm" />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* RIGHT OPERATIONS RAIL (4 Columns, aligned to Recent Activities bottom) */}
        <div className="xl:col-span-4 flex flex-col gap-4">
          {/* 1. Shift Status & Quick Intake Primary CTA */}
          <div className="bg-white border border-line rounded-2xl p-3.5 shadow-card flex items-center justify-between gap-2 animate-card-in stagger-1">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-canvas border border-line text-xs font-semibold text-ink">
              <span className={`w-2 h-2 rounded-full ${availMeta.dotClass}`} />
              <span>{availMeta.label}</span>
            </div>

            <button
              type="button"
              onClick={() => setQuickIntakeOpen?.(true)}
              className="px-3.5 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition-colors press-fx"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Quick Intake</span>
            </button>
          </div>

          {/* 2. Active Location Hubs Card (Dark Slate Focal Accent) */}
          <div className="rounded-2xl bg-[#14171D] text-white p-5 shadow-md space-y-4 relative overflow-hidden animate-card-in stagger-2 card-hover-lift">
            <div className="w-32 h-32 rounded-full bg-orange-500/10 absolute -right-10 -top-10 pointer-events-none" />
            <div className="relative z-10 flex items-start justify-between gap-2">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">
                  ACTIVE LOCATION HUBS
                </p>
                <h3 className="text-base font-extrabold mt-1">
                  Hub {activeOfficeLocationCode} • Terminal Network
                </h3>
              </div>
              <div className="w-8 h-8 rounded-xl bg-white/10 flex items-center justify-center shrink-0">
                <MapPin className="w-4 h-4 text-orange-400" />
              </div>
            </div>

            <div className="relative z-10 flex items-center gap-2 text-xs text-zinc-300">
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
              <span className="tabular-nums font-medium">
                {openPoolCount} Unassigned • {activeProgFleetCount} In Progress fleet-wide
              </span>
            </div>

            <div className="relative z-10 flex flex-wrap gap-1.5">
              {hubOpenCounts.length > 0 ? (
                hubOpenCounts.map(([hub, count]) => (
                  <span
                    key={hub}
                    className="px-2.5 py-1 rounded-lg bg-white/10 border border-white/10 text-[11px] font-mono font-semibold text-zinc-200 tabular-nums"
                  >
                    {hub}: {count} open
                  </span>
                ))
              ) : (
                <span className="px-2.5 py-1 rounded-lg bg-white/10 text-[11px] text-zinc-300">
                  All terminals clear
                </span>
              )}
            </div>

            <div className="relative z-10 pt-2 border-t border-white/10 flex items-center justify-between">
              <span className="text-[11px] text-zinc-400 tabular-nums">
                Fleet Resolution: <strong className="text-white">{resolutionPercentage}%</strong>
              </span>
              {canViewTerminals && (
                <button
                  type="button"
                  onClick={() => setActiveView('terminals')}
                  className="text-xs font-bold text-orange-400 hover:text-orange-300 inline-flex items-center gap-1 press-fx"
                >
                  <span>Switch Hub</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* 3. Quick Actions Pill Row (Replaces redundant Intake & Sync with actionable views) */}
          <div className="bg-white border border-line rounded-2xl p-3.5 shadow-card space-y-2.5 animate-card-in stagger-3">
            <p className="text-[10px] font-bold uppercase tracking-wider text-ink-faint px-0.5">
              Quick Actions
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-2 gap-2">
              {canViewTickets ? (
                <button
                  type="button"
                  onClick={() => setActiveView('tickets')}
                  className="px-3 py-2 rounded-xl bg-canvas hover:bg-orange-50 hover:border-orange-200 border border-line text-xs font-semibold text-ink inline-flex items-center justify-center gap-1.5 transition-colors press-fx"
                >
                  <Inbox className="w-3.5 h-3.5 text-orange-500" />
                  <span>Ticket Queue</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setActiveView('assets')}
                  className="px-3 py-2 rounded-xl bg-canvas hover:bg-orange-50 hover:border-orange-200 border border-line text-xs font-semibold text-ink inline-flex items-center justify-center gap-1.5 transition-colors press-fx"
                >
                  <Inbox className="w-3.5 h-3.5 text-orange-500" />
                  <span>Assets</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setActiveView('workbench')}
                className="px-3 py-2 rounded-xl bg-canvas hover:bg-orange-50 hover:border-orange-200 border border-line text-xs font-semibold text-ink inline-flex items-center justify-center gap-1.5 transition-colors press-fx"
              >
                <Wrench className="w-3.5 h-3.5 text-orange-500" />
                <span>Workbench</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveView('calendar')}
                className="px-3 py-2 rounded-xl bg-canvas hover:bg-orange-50 hover:border-orange-200 border border-line text-xs font-semibold text-ink inline-flex items-center justify-center gap-1.5 transition-colors press-fx"
              >
                <CalendarDays className="w-3.5 h-3.5 text-orange-500" />
                <span>Calendar</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveView('notes')}
                className="px-3 py-2 rounded-xl bg-canvas hover:bg-orange-50 hover:border-orange-200 border border-line text-xs font-semibold text-ink inline-flex items-center justify-center gap-1.5 transition-colors press-fx"
              >
                <BookOpen className="w-3.5 h-3.5 text-orange-500" />
                <span>Log Note</span>
              </button>
            </div>
          </div>

          {/* 4. Active Capacity & Support Mode Split */}
          <div className="bg-white border border-line rounded-2xl p-5 shadow-card space-y-3.5 animate-card-in stagger-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold text-ink-subtle">Active Capacity &amp; Split</p>
                <p className="text-lg font-extrabold text-ink tabular-nums mt-0.5">
                  {myResolvedCount}{' '}
                  <span className="text-xs font-medium text-ink-subtle">
                    / {targetMonthlyCap} monthly target
                  </span>
                </p>
              </div>
              <div className="w-8 h-8 rounded-xl bg-orange-500/10 text-orange-600 flex items-center justify-center">
                <Activity className="w-4 h-4" />
              </div>
            </div>

            {/* Animated Segmented Bar */}
            <div className="h-2.5 w-full rounded-full bg-canvas overflow-hidden flex gap-0.5 p-0.5 border border-line">
              <div
                style={{ width: `${Math.max(targetPct > 0 ? 6 : 0, Math.round((targetPct * remotePct) / 100))}%` }}
                className="h-full rounded-full bg-orange-500 animate-bar-x"
                title={`Remote AnyDesk: ${remotePct}%`}
              />
              <div
                style={{ width: `${Math.max(targetPct > 0 && onsitePct > 0 ? 6 : 0, Math.round((targetPct * onsitePct) / 100))}%` }}
                className="h-full rounded-full bg-orange-300 animate-bar-x"
                title={`On-Site: ${onsitePct}%`}
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs pt-1">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-sm bg-orange-500 shrink-0" />
                <span className="text-ink-subtle truncate">Remote ({modeCounts.remote})</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-sm bg-orange-300 shrink-0" />
                <span className="text-ink-subtle truncate">On-Site ({modeCounts.onsite})</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500 shrink-0" />
                <span className="text-ink-subtle truncate">Sign-Off ({signOffMetric.signedOffCount})</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-sm bg-indigo-500 shrink-0" />
                <span className="text-ink-subtle truncate">Open Pool ({openPoolCount})</span>
              </div>
            </div>
          </div>

          {/* 5. Saved Repair Notes Mini-Feed (Stretches to align cleanly with Recent Activities) */}
          <div className="bg-white border border-line rounded-2xl p-5 shadow-card flex-1 flex flex-col justify-between gap-3 animate-card-in stagger-5">
            <div className="space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-line-subtle">
                <div className="flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-orange-500" />
                  <h3 className="text-sm font-bold text-ink">
                    Saved Repair Notes ({savedRepairNotes.length})
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveView('notes')}
                  className="w-7 h-7 rounded-lg bg-canvas hover:bg-orange-50 text-ink-subtle hover:text-orange-600 border border-line flex items-center justify-center transition-colors press-fx"
                  aria-label="Open Saved Repair Notes"
                  title="Open Saved Repair Notes"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="space-y-2.5">
                {savedRepairNotes.length === 0 ? (
                  <div className="text-center py-6 text-ink-subtle space-y-1">
                    <BookOpen className="w-5 h-5 mx-auto text-ink-faint" />
                    <p className="text-xs">No saved repair notes yet</p>
                  </div>
                ) : (
                  savedRepairNotes.slice(0, 5).map((note) => (
                    <div
                      key={note.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => setActiveView('notes')}
                      onKeyDown={(e) => {
                        if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                          e.preventDefault();
                          setActiveView('notes');
                        }
                      }}
                      className="p-3 rounded-xl bg-canvas hover:bg-orange-50/70 dark:hover:bg-zinc-800/70 border border-line hover:border-orange-200 cursor-pointer transition-all duration-150 space-y-1 group focus:outline-none focus:ring-2 focus:ring-orange-500/40"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-surface border border-line-dark text-ink-muted">
                          {note.taskCode}
                        </span>
                        <span className="text-[10px] text-ink-subtle font-semibold tabular-nums">
                          {note.checklistSteps.length} SOP steps
                        </span>
                      </div>
                      <h4 className="text-xs font-bold text-ink group-hover:text-orange-600 transition-colors line-clamp-1">
                        {note.title}
                      </h4>
                      {note.symptomAndFixNote && (
                        <p className="text-[11px] text-ink-subtle line-clamp-1">
                          {note.symptomAndFixNote}
                        </p>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setActiveView('notes')}
              className="w-full py-2 rounded-xl bg-canvas hover:bg-line-subtle text-ink border border-line text-xs font-bold inline-flex items-center justify-center gap-1 transition-colors press-fx"
            >
              <span>View All</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* LOWER FULL-WIDTH ROW: GitHub Contributions Activity Heatmap spanning across both columns */}
      <ActivityHeatmapCard tickets={myTickets} />

      <IncompleteCredentialsDrawer
        isOpen={isCredentialsDrawerOpen}
        onClose={() => setCredentialsDrawerOpen(false)}
        onCompleted={loadIncompleteSummary}
      />
    </div>
  );
};
