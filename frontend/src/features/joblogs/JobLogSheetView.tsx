// @spec SR-03 & F-08: Authoritative IT Specialist Job Logs Sheet & Safe XLSX Export
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  FileSpreadsheet,
  Download,
  Search,
  UserCheck,
  Loader2,
  AlertCircle,
  RefreshCw,
  X,
  Link2,
  History,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { StatusBadge } from '../../components/common/StatusBadge';
import { LinkTicketRequesterModal } from '../../components/tickets/LinkTicketRequesterModal';
import { PastJobLogModal } from '../../components/tickets/PastJobLogModal';
import { pastJobRequestsApi, ticketsApi, type PastJobRequestItem } from '../../api/client';
import { normalizeApiError } from '../../utils/errorUtils';
import { mapStaffTicket } from '../../utils/mapStaffTicket';
import { formatDurationCompact, formatStandardTime } from '../../utils/timeFormat';
import type { Ticket } from '../../types/ticket';

const MODE_OPTIONS: Array<{ value: 'ALL' | 'SITE' | 'REM'; label: string }> = [
  { value: 'ALL', label: 'All Modes' },
  { value: 'SITE', label: 'On-Site (SITE)' },
  { value: 'REM', label: 'Remote (REM)' },
];

export const JobLogSheetView: React.FC = () => {
  const currentUser = useAppStore((state) => state.currentUser);
  const queueTickets = useAppStore((state) => state.tickets);
  const itTeamMembers = useAppStore((state) => state.itTeamMembers);
  const serverDictionaries = useAppStore((state) => state.serverDictionaries);
  const setSelectedTicketId = useAppStore((state) => state.setSelectedTicketId);
  const addToast = useAppStore((state) => state.addToast);

  const activeCompanies = useMemo(
    () => (serverDictionaries?.companies ?? []).filter((c) => c.is_active !== false),
    [serverDictionaries?.companies]
  );

  const [historyTickets, setHistoryTickets] = useState<Ticket[]>([]);
  const [pastJobRequests, setPastJobRequests] = useState<PastJobRequestItem[]>([]);
  const [isProcessingPastReqId, setIsProcessingPastReqId] = useState<string | null>(null);
  const [rejectingPastReqId, setRejectingPastReqId] = useState<string | null>(null);
  const [pastRejectReason, setPastRejectReason] = useState('');
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [companyFilter, setCompanyFilter] = useState('ALL');
  const [modeFilter, setModeFilter] = useState<'ALL' | 'SITE' | 'REM'>('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sheetSearch, setSheetSearch] = useState('');
  const [unlinkedOnly, setUnlinkedOnly] = useState(false);
  const [pageSize, setPageSize] = useState<50 | 100 | 250>(100);
  const [currentPage, setCurrentPage] = useState(1);
  const [ticketToLink, setTicketToLink] = useState<Ticket | null>(null);
  const [isPastJobModalOpen, setIsPastJobModalOpen] = useState(false);

  const isSupervisorOrAdmin = currentUser?.role === 'admin' || currentUser?.role === 'supervisor';
  const canLinkRequester =
    currentUser?.role === 'it' || currentUser?.role === 'supervisor' || currentUser?.role === 'admin';
  const accountEmployeeName = currentUser?.name ?? 'IT Specialist';

  useEffect(() => {
    if (companyFilter !== 'ALL' && serverDictionaries && !activeCompanies.some((c) => c.code === companyFilter)) {
      setCompanyFilter('ALL');
    }
  }, [companyFilter, serverDictionaries, activeCompanies]);

  const loadAuthoritativeHistory = useCallback(async () => {
    setIsLoadingHistory(true);
    setHistoryError(null);
    try {
      const techIdParam =
        isSupervisorOrAdmin || (currentUser?.role === 'it' && unlinkedOnly)
          ? undefined
          : currentUser?.id;
      const [, data] = await Promise.all([
        useAppStore.getState().fetchDictionaries(),
        ticketsApi.getHistory({
          technician_id: techIdParam,
          limit: 2000,
          status: 'ALL',
          ...(unlinkedOnly ? { unlinked_only: true } : {}),
        }),
      ]);

      const dicts = useAppStore.getState().serverDictionaries;
      const currentStaff = useAppStore.getState().itTeamMembers;

      if (Array.isArray(data)) {
        const mapped = data.map((row) =>
          mapStaffTicket(
            row,
            dicts,
            (currentStaff || []).find((m: { id: string; name: string }) => m.id === row.assigned_tech_id)?.name
          )
        );
        setHistoryTickets(mapped);
      } else {
        setHistoryTickets([]);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load authoritative job history';
      setHistoryError(msg);
      setHistoryTickets([]);
    } finally {
      setIsLoadingHistory(false);
    }
  }, [isSupervisorOrAdmin, currentUser?.id, unlinkedOnly]);

  const loadPastJobRequests = useCallback(async () => {
    try {
      const list = await pastJobRequestsApi?.list?.();
      setPastJobRequests(Array.isArray(list) ? list : []);
    } catch {
      setPastJobRequests([]);
    }
  }, []);

  useEffect(() => {
    if (!isSupervisorOrAdmin && currentUser?.id) {
      loadAuthoritativeHistory();
      loadPastJobRequests();
    } else if (isSupervisorOrAdmin) {
      loadAuthoritativeHistory();
      loadPastJobRequests();
    }
  }, [loadAuthoritativeHistory, loadPastJobRequests]);

  const handleApprovePastJobRequest = async (reqId: string) => {
    setIsProcessingPastReqId(reqId);
    try {
      const updated = await pastJobRequestsApi.approve(reqId);
      addToast(
        'Past Job Approved',
        updated.approved_ticket_code
          ? `Added ${updated.approved_ticket_code} to Job Logs.`
          : 'Past job log approved and added to Job Logs.',
        'success'
      );
      useAppStore.getState().invalidateHubSummaries?.();
      await Promise.all([loadPastJobRequests(), loadAuthoritativeHistory()]);
      useAppStore.getState().fetchQueueApi?.();
    } catch (err) {
      addToast('Approval Failed', normalizeApiError(err, 'Unable to approve past job request'), 'warning');
    } finally {
      setIsProcessingPastReqId(null);
    }
  };

  const handleRejectPastJobRequest = async (reqId: string) => {
    const clean = pastRejectReason.trim();
    if (clean.length < 3) {
      addToast('Reason Required', 'Please enter at least 3 characters for rejection reason.', 'warning');
      return;
    }
    setIsProcessingPastReqId(reqId);
    try {
      await pastJobRequestsApi.reject(reqId, clean);
      addToast('Past Job Rejected', 'The technician can review the rejection reason.', 'success');
      setRejectingPastReqId(null);
      setPastRejectReason('');
      await loadPastJobRequests();
    } catch (err) {
      addToast('Rejection Failed', normalizeApiError(err, 'Unable to reject past job request'), 'warning');
    } finally {
      setIsProcessingPastReqId(null);
    }
  };

  const candidateTickets = useMemo(() => {
    const list = historyTickets.length > 0 ? historyTickets : queueTickets;
    const map = new Map<string, Ticket>();
    for (const t of list) {
      map.set(t.id, t);
    }
    for (const t of queueTickets) {
      if (!map.has(t.id)) {
        map.set(t.id, t);
      }
    }
    const combined = Array.from(map.values());

    if (isSupervisorOrAdmin || (currentUser?.role === 'it' && unlinkedOnly)) {
      return combined;
    }
    return combined.filter((t) => {
      if (!currentUser?.id) return false;
      return (
        t.workedById === currentUser.id ||
        t.assigned_tech_id === currentUser.id ||
        Boolean(t.collaborator_ids?.includes(currentUser.id))
      );
    });
  }, [isSupervisorOrAdmin, currentUser?.id, currentUser?.role, unlinkedOnly, historyTickets, queueTickets]);

  const unlinkedCount = useMemo(
    () => candidateTickets.filter((t) => !t.requesterId).length,
    [candidateTickets]
  );

  const filteredLogs = useMemo(() => {
    const compareOptionalDesc = (a?: string, b?: string): number => {
      if (a && !b) return -1;
      if (!a && b) return 1;
      if (!a && !b) return 0;
      if (a === b) return 0;
      return b! > a! ? 1 : -1;
    };

    return candidateTickets
      .filter((t) => {
        if (unlinkedOnly && t.requesterId) return false;
        if (companyFilter !== 'ALL' && t.companyCode !== companyFilter) return false;
        if (modeFilter !== 'ALL' && t.mode !== modeFilter) return false;
        const started = t.dateStarted ? t.dateStarted.slice(0, 10) : '';
        if (dateFrom && (!started || started < dateFrom)) return false;
        if (dateTo && (!started || started > dateTo)) return false;
        const q = sheetSearch.trim().toLowerCase();
        if (!q) return true;
        return (
          t.ticketCode.toLowerCase().includes(q) ||
          t.requestor.toLowerCase().includes(q) ||
          t.task.toLowerCase().includes(q) ||
          t.location.toLowerCase().includes(q) ||
          t.description.toLowerCase().includes(q) ||
          (t.workedBy && t.workedBy.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => {
        return (
          compareOptionalDesc(a.dateStarted?.slice(0, 10), b.dateStarted?.slice(0, 10)) ||
          compareOptionalDesc(a.dateFinished?.slice(0, 10), b.dateFinished?.slice(0, 10)) ||
          compareOptionalDesc(a.timeStarted?.slice(0, 8), b.timeStarted?.slice(0, 8)) ||
          compareOptionalDesc(a.timeFinished?.slice(0, 8), b.timeFinished?.slice(0, 8)) ||
          compareOptionalDesc(a.id, b.id)
        );
      });
  }, [candidateTickets, unlinkedOnly, companyFilter, modeFilter, dateFrom, dateTo, sheetSearch]);

  const totalPages = Math.max(1, Math.ceil(filteredLogs.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const pageStartIndex = (safePage - 1) * pageSize;
  const paginatedLogs = useMemo(
    () => filteredLogs.slice(pageStartIndex, pageStartIndex + pageSize),
    [filteredLogs, pageStartIndex, pageSize]
  );

  useEffect(() => {
    setCurrentPage(1);
  }, [companyFilter, modeFilter, dateFrom, dateTo, sheetSearch, unlinkedOnly, pageSize]);

  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages);
  }, [currentPage, totalPages]);

  const ledgerSummary = useMemo(() => {
    let totalHours = 0;
    let siteCount = 0;
    let remCount = 0;
    for (const t of filteredLogs) {
      if (t.duration != null && !Number.isNaN(t.duration)) totalHours += t.duration;
      if (t.mode === 'SITE') siteCount++;
      else if (t.mode === 'REM') remCount++;
    }
    return { totalHours, siteCount, remCount };
  }, [filteredLogs]);

  const exportJobLogsXlsx = async () => {
    try {
      const blob = await ticketsApi.downloadJobLogsXLSX({
        ...(dateFrom ? { date_from: dateFrom } : {}),
        ...(dateTo ? { date_to: dateTo } : {}),
      });
      const url = window.URL.createObjectURL(new Blob([blob]));
      const link = document.createElement('a');
      link.href = url;
      const fileName = isSupervisorOrAdmin
        ? `all_staff_job_logs_${Date.now()}.xlsx`
        : `${currentUser?.username || 'my'}_job_logs.xlsx`;
      link.setAttribute('download', fileName);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);

      addToast('Export Complete', `Exported verified job log records to ${fileName}`, 'success');
    } catch (err: unknown) {
      const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      addToast('Export Failed', detail || 'Failed to download Excel job logs', 'warning');
    }
  };

  return (
    <div className="space-y-4 pb-8 animate-fade-in">
      {/* Slim Top Header & Primary Export Strip */}
      <div className="bg-surface border border-line rounded-2xl p-3 sm:p-3.5 shadow-card flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 sm:gap-3 animate-card-in stagger-1">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-1 h-4 rounded-full bg-orange-500 shrink-0" />
            <h1 className="text-sm font-bold text-ink tracking-tight truncate">
              {isSupervisorOrAdmin ? 'All Staff Job Logs Ledger' : `My Job Logs — ${accountEmployeeName}`}
            </h1>
          </div>

          {!isSupervisorOrAdmin && (
            <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-orange-50 dark:bg-orange-500/15 text-orange-600 dark:text-orange-300 border border-orange-200 dark:border-orange-500/30 text-[11px] font-bold">
              <UserCheck className="w-3 h-3" />
              <span>Account: {accountEmployeeName}</span>
            </span>
          )}

          <span className="px-2.5 py-0.5 rounded-full bg-canvas border border-line text-[11px] font-semibold text-ink-subtle tabular-nums shrink-0">
            {filteredLogs.length} Record{filteredLogs.length === 1 ? '' : 's'}
          </span>

          {filteredLogs.length > 0 && (
            <span className="hidden xl:inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-canvas border border-line text-[11px] font-mono text-ink-subtle tabular-nums">
              <span>SITE {ledgerSummary.siteCount}</span>
              <span>•</span>
              <span>REM {ledgerSummary.remCount}</span>
              <span>•</span>
              <span className="font-bold text-emerald-700 dark:text-emerald-400">
                {formatDurationCompact(ledgerSummary.totalHours)}
              </span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {canLinkRequester && (
            <button
              type="button"
              onClick={() => setIsPastJobModalOpen(true)}
              className="py-1.5 px-3 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-bold inline-flex items-center gap-1.5 transition-colors press-fx shrink-0"
              title="Temporary tool: record resolved IT work completed outside Tiketa"
            >
              <History className="w-3.5 h-3.5" />
              <span>Log Past Job</span>
            </button>
          )}
          <button
            type="button"
            onClick={loadAuthoritativeHistory}
            disabled={isLoadingHistory}
            className="py-1.5 px-3 rounded-xl bg-canvas hover:bg-orange-50 dark:hover:bg-orange-500/15 text-ink hover:text-orange-600 border border-line text-xs font-semibold inline-flex items-center gap-1.5 transition-colors press-fx shrink-0"
            title="Refresh job logs"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoadingHistory ? 'animate-spin text-orange-500' : ''}`} />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={exportJobLogsXlsx}
            disabled={filteredLogs.length === 0}
            className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3 sm:px-3.5 py-1.5 rounded-xl bg-orange-500 hover:bg-orange-600 disabled:opacity-40 text-white text-xs font-bold shadow-sm transition-colors press-fx tabular-nums"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span className="sm:hidden">Export XLSX ({filteredLogs.length})</span>
            <span className="hidden sm:inline">Export Filtered Job Logs (XLSX) • {filteredLogs.length} Records</span>
          </button>
        </div>
      </div>

      {/* Past Job Validation Queue */}
      {(() => {
        const visibleRequests = isSupervisorOrAdmin
          ? pastJobRequests.filter((r) => r.status === 'pending')
          : pastJobRequests.filter((r) => r.status === 'pending' || r.status === 'rejected');
        if (visibleRequests.length === 0) return null;
        return (
          <div className="bg-surface border border-amber-200 dark:border-amber-500/30 rounded-2xl p-4 shadow-card space-y-2.5 animate-card-in">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-amber-600" />
                <span className="text-xs font-bold uppercase tracking-wider text-ink">
                  {isSupervisorOrAdmin
                    ? `Pending Past Job Validations (${visibleRequests.length})`
                    : `My Past Job Submissions (${visibleRequests.length})`}
                </span>
              </div>
              <span className="text-[11px] text-ink-subtle">
                {isSupervisorOrAdmin
                  ? 'Approve to record into Job Logs as Closed (CLSD)'
                  : 'Awaiting Admin / Supervisor validation'}
              </span>
            </div>
            <div className="divide-y divide-line border border-line rounded-xl overflow-hidden bg-canvas">
              {visibleRequests.map((req) => (
                <div key={req.id} className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          req.status === 'rejected'
                            ? 'bg-rose-100 text-rose-700 border border-rose-200'
                            : 'bg-amber-100 text-amber-800 border border-amber-200'
                        }`}
                      >
                        {req.status}
                      </span>
                      <span className="font-bold text-ink">
                        {req.technician_name || req.submitter_name || 'IT Staff'}
                      </span>
                      <span className="text-ink-subtle">•</span>
                      <span className="font-medium text-ink">
                        {req.requester_name || (req.employee_id ? `Employee #${req.employee_id}` : 'Unspecified')}
                      </span>
                      {req.task_name && (
                        <>
                          <span className="text-ink-subtle">•</span>
                          <span className="text-ink-muted">{req.task_name}</span>
                        </>
                      )}
                    </div>
                    <div className="text-[11px] text-ink-subtle font-mono">
                      {req.date_started || 'Today'} {req.time_started ? formatStandardTime(req.time_started) : ''}
                      {req.date_finished ? ` → ${req.date_finished} ${req.time_finished ? formatStandardTime(req.time_finished) : ''}` : ''}
                      {req.location_name ? ` • ${req.location_name}` : ''}
                    </div>
                    {req.description && (
                      <p className="text-[11px] text-ink-muted truncate max-w-2xl">{req.description}</p>
                    )}
                    {req.status === 'rejected' && req.rejection_reason && (
                      <p className="text-[11px] text-rose-600 font-semibold">
                        Rejection reason: {req.rejection_reason}
                      </p>
                    )}
                  </div>
                  {isSupervisorOrAdmin && req.status === 'pending' && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {rejectingPastReqId === req.id ? (
                        <>
                          <input
                            type="text"
                            aria-label="Rejection reason"
                            value={pastRejectReason}
                            onChange={(e) => setPastRejectReason(e.target.value)}
                            placeholder="Reason for rejection..."
                            className="px-2.5 py-1 bg-surface border border-line rounded-lg text-xs text-ink focus:outline-none focus:border-rose-500"
                          />
                          <button
                            type="button"
                            disabled={isProcessingPastReqId === req.id}
                            onClick={() => void handleRejectPastJobRequest(req.id)}
                            className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold disabled:opacity-50"
                          >
                            Confirm Reject
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRejectingPastReqId(null);
                              setPastRejectReason('');
                            }}
                            className="px-2 py-1 rounded-lg text-xs font-semibold text-ink-subtle hover:text-ink"
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={isProcessingPastReqId === req.id}
                            onClick={() => void handleApprovePastJobRequest(req.id)}
                            className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50"
                          >
                            {isProcessingPastReqId === req.id ? 'Approving...' : 'Approve'}
                          </button>
                          <button
                            type="button"
                            disabled={isProcessingPastReqId === req.id}
                            onClick={() => {
                              setRejectingPastReqId(req.id);
                              setPastRejectReason('');
                            }}
                            className="px-3 py-1.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold disabled:opacity-50"
                          >
                            Reject
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        );
      })()}

      {/* Main 15-Column Ledger Surface */}
      <div className="bg-surface border border-line rounded-2xl p-4 shadow-card space-y-3.5 animate-card-in stagger-2">
        {/* Filter Strip */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-line">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-2 mr-1">
              <FileSpreadsheet className="w-4 h-4 text-orange-500" />
              <span className="text-xs font-bold uppercase tracking-wider text-ink">
                {isSupervisorOrAdmin
                  ? `All Job Log Records (${filteredLogs.length})`
                  : `${accountEmployeeName}'s Job Log Sheet (${filteredLogs.length} Records)`}
              </span>
            </div>

            <div
              role="group"
              aria-label="Filter by support mode"
              className="inline-flex items-center gap-1 p-1 rounded-xl bg-canvas border border-line"
            >
              {MODE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setModeFilter(opt.value)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all duration-150 press-fx ${
                    modeFilter === opt.value
                      ? 'bg-orange-500 text-white shadow-xs'
                      : 'text-ink-subtle hover:text-ink'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:flex sm:flex-wrap sm:items-center gap-2">
            <div className="relative sm:w-56">
              <Search className="w-3.5 h-3.5 text-ink-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                aria-label="Search job logs"
                value={sheetSearch}
                onChange={(e) => setSheetSearch(e.target.value)}
                placeholder="Filter job logs..."
                className="w-full pl-8 pr-7 py-1.5 bg-canvas border border-line rounded-xl text-xs text-ink placeholder:text-ink-faint focus:outline-none focus:border-orange-500 transition-colors"
              />
              {sheetSearch && (
                <button
                  type="button"
                  aria-label="Clear job log search"
                  onClick={() => setSheetSearch('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded text-ink-subtle hover:text-ink"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              <input
                type="date"
                aria-label="Filter job logs from date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="px-2.5 py-1.5 bg-canvas border border-line rounded-xl text-xs text-ink focus:outline-none focus:border-orange-500"
              />
              <span className="text-[11px] text-ink-subtle">to</span>
              <input
                type="date"
                aria-label="Filter job logs to date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="px-2.5 py-1.5 bg-canvas border border-line rounded-xl text-xs text-ink focus:outline-none focus:border-orange-500"
              />
              {(dateFrom || dateTo) && (
                <button
                  type="button"
                  aria-label="Clear date range"
                  onClick={() => {
                    setDateFrom('');
                    setDateTo('');
                  }}
                  className="px-2 py-1.5 rounded-xl border border-line text-[11px] font-semibold text-ink-subtle hover:text-ink"
                >
                  Clear
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              {canLinkRequester && (
                <button
                  type="button"
                  onClick={() => setUnlinkedOnly((v) => !v)}
                  aria-pressed={unlinkedOnly}
                  className={`py-1.5 px-2.5 rounded-xl text-xs font-bold border inline-flex items-center gap-1.5 transition-colors press-fx shrink-0 ${
                    unlinkedOnly
                      ? 'bg-amber-500 text-white border-amber-500'
                      : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                  }`}
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span className="whitespace-nowrap">Unlinked Only ({unlinkedCount})</span>
                </button>
              )}

              <select
                aria-label="Filter by company"
                value={companyFilter}
                onChange={(e) => setCompanyFilter(e.target.value)}
                className="flex-1 sm:flex-initial min-w-0 px-3 py-1.5 rounded-xl bg-canvas border border-line text-xs font-semibold text-ink focus:outline-none focus:border-orange-500"
              >
                <option value="ALL">All {activeCompanies.length} Companies</option>
                {activeCompanies.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} — {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Horizontally Scrollable 15-Column Job Log Table */}
        <div className="overflow-x-auto rounded-xl border border-line">
          <table className="w-full text-left border-collapse whitespace-nowrap text-xs">
            <thead>
              <tr className="bg-canvas text-ink-subtle text-[11px] font-bold uppercase tracking-wider border-b border-line">
                <th className="py-2.5 px-3">Ticket ID</th>
                <th className="py-2.5 px-3">Company</th>
                <th className="py-2.5 px-3">Mode</th>
                <th className="py-2.5 px-3">Department</th>
                <th className="py-2.5 px-3">Requestor</th>
                <th className="py-2.5 px-3">Task</th>
                <th className="py-2.5 px-3">Description</th>
                <th className="py-2.5 px-3">Month</th>
                <th className="py-2.5 px-3">Date Started</th>
                <th className="py-2.5 px-3">Time Started</th>
                <th className="py-2.5 px-3">Time Finished</th>
                <th className="py-2.5 px-3">Duration</th>
                <th className="py-2.5 px-3">Date Finished</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3">Location</th>
                <th className="py-2.5 px-3">Worked By</th>
                <th className="py-2.5 px-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {isLoadingHistory && candidateTickets.length === 0 ? (
                <tr>
                  <td colSpan={17} className="py-12 text-center text-xs">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <Loader2 className="w-6 h-6 animate-spin text-orange-500" />
                      <span className="font-bold text-ink">Loading authoritative job logs...</span>
                      <span className="text-ink-subtle text-[11px]">
                        Fetching official records from server history ledger
                      </span>
                    </div>
                  </td>
                </tr>
              ) : historyError ? (
                <tr>
                  <td colSpan={17} className="py-12 text-center text-xs">
                    <div className="flex flex-col items-center justify-center gap-2 text-rose-600 dark:text-rose-400">
                      <AlertCircle className="w-6 h-6 text-rose-500" />
                      <span className="font-bold text-sm">Failed to load job history</span>
                      <span className="text-ink-subtle max-w-md">{historyError}</span>
                      <button
                        type="button"
                        onClick={loadAuthoritativeHistory}
                        className="mt-1 px-4 py-1.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold transition-colors shadow-xs press-fx"
                      >
                        Retry Loading
                      </button>
                    </div>
                  </td>
                </tr>
              ) : filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={17} className="py-12 text-center text-xs">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <FileSpreadsheet className="w-8 h-8 text-ink-faint" />
                      <span className="font-bold text-ink">No Job Logs Found</span>
                      <span className="text-ink-subtle text-[11px] max-w-sm">
                        {candidateTickets.length === 0
                          ? 'No job logs recorded in the ledger yet.'
                          : 'No job log records matched the current filter criteria.'}
                      </span>
                    </div>
                  </td>
                </tr>
              ) : (
                paginatedLogs.map((t) => (
                  <tr
                    key={t.id}
                    onClick={() => setSelectedTicketId(t.id)}
                    className="hover:bg-orange-50/50 dark:hover:bg-orange-500/10 cursor-pointer transition-colors"
                  >
                    <td className="py-2.5 px-3 font-mono font-bold text-orange-600 dark:text-orange-400">
                      {t.ticketCode}
                    </td>
                    <td className="py-2.5 px-3 font-semibold text-ink">
                      {t.companyCode} — {t.company}
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`font-mono text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                          t.mode === 'SITE'
                            ? 'bg-orange-50 dark:bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-200 dark:border-orange-500/30'
                            : 'bg-sky-50 dark:bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-500/30'
                        }`}
                      >
                        {t.mode}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-ink-muted">{t.department}</td>
                    <td className="py-2.5 px-3 font-semibold text-ink">
                      <span className="inline-flex items-center gap-1.5">
                        <span>{t.requestor}</span>
                        {!t.requesterId && (
                          <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                            Unlinked
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-medium text-ink">{t.task}</td>
                    <td className="py-2.5 px-3 max-w-[260px] truncate text-ink-subtle">
                      {t.description}
                    </td>
                    <td className="py-2.5 px-3 text-ink-subtle">{t.month}</td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-ink">{t.dateStarted}</td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-ink">
                      {formatStandardTime(t.timeStarted)}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-ink-subtle">
                      {formatStandardTime(t.timeFinished)}
                    </td>
                    <td className="py-2.5 px-3 font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatDurationCompact(t.duration)}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-ink-subtle">
                      {t.dateFinished ?? '—'}
                    </td>
                    <td className="py-2.5 px-3">
                      <StatusBadge status={t.status} size="sm" />
                    </td>
                    <td className="py-2.5 px-3 font-semibold text-ink">
                      {t.location} ({t.locationCode})
                    </td>
                    <td className="py-2.5 px-3 font-semibold text-ink">
                      {(() => {
                        const primary = t.workedBy?.trim() || 'Unassigned';
                        const extraIds = (t.collaborator_ids ?? []).filter(
                          (cid) => cid && cid !== (t.assigned_tech_id || t.workedById)
                        );
                        if (extraIds.length === 0) return primary;
                        const extraNames = extraIds
                          .map((cid) => itTeamMembers.find((m) => m.id === cid)?.name)
                          .filter((n): n is string => Boolean(n));
                        return extraNames.length > 0
                          ? `${primary} / ${extraNames.join(' / ')}`
                          : `${primary} (+${extraIds.length})`;
                      })()}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {canLinkRequester && !t.requesterId && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setTicketToLink(t);
                            }}
                            aria-label={`Link requester for ${t.ticketCode}`}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-50 border border-amber-200 hover:bg-amber-100 text-amber-800 text-xs font-bold transition-colors press-fx"
                          >
                            <Link2 className="w-3 h-3" />
                            <span>Link</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedTicketId(t.id);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-canvas border border-line hover:bg-orange-500 hover:text-white hover:border-orange-500 text-ink text-xs font-semibold transition-colors press-fx"
                        >
                          {isSupervisorOrAdmin || t.status !== 'CLSD' ? 'Edit' : 'View'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {filteredLogs.length > 0 && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 text-xs text-ink-subtle">
            <div className="flex items-center gap-3 flex-wrap">
              <span className="tabular-nums">
                Showing <strong className="text-ink">{pageStartIndex + 1}</strong>–
                <strong className="text-ink">
                  {Math.min(pageStartIndex + pageSize, filteredLogs.length)}
                </strong>{' '}
                of <strong className="text-ink">{filteredLogs.length}</strong>
              </span>
              <label className="inline-flex items-center gap-1.5">
                <span>Rows per page:</span>
                <select
                  aria-label="Job log rows per page"
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value) as 50 | 100 | 250)}
                  className="px-2 py-1 rounded-lg bg-canvas border border-line text-xs font-semibold text-ink focus:outline-none focus:border-orange-500"
                >
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                  <option value={250}>250</option>
                </select>
              </label>
            </div>
            <div className="inline-flex items-center gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1 rounded-lg border border-line bg-canvas text-ink font-semibold hover:bg-orange-50 dark:hover:bg-orange-500/15 disabled:opacity-40"
              >
                Prev
              </button>
              <span className="tabular-nums font-semibold text-ink">
                Page {safePage} of {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="px-3 py-1 rounded-lg border border-line bg-canvas text-ink font-semibold hover:bg-orange-50 dark:hover:bg-orange-500/15 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      <LinkTicketRequesterModal
        ticket={ticketToLink}
        onClose={() => setTicketToLink(null)}
        onLinked={() => {
          loadAuthoritativeHistory();
          useAppStore.getState().fetchQueueApi?.();
        }}
      />

      <PastJobLogModal
        isOpen={isPastJobModalOpen}
        onClose={() => setIsPastJobModalOpen(false)}
        onCreated={() => {
          loadPastJobRequests();
          loadAuthoritativeHistory();
          useAppStore.getState().fetchQueueApi?.();
        }}
      />
    </div>
  );
};
