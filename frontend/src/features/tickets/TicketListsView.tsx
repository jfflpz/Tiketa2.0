// @spec FR-QUEUE-01..04: Unified Ticket Lists Screen with Table View & 3-Column Kanban Switcher
import React, { useState, useEffect } from 'react';
import {
  List,
  LayoutGrid,
  Plus,
  RefreshCw,
  Inbox,
  Wrench,
  Clock,
  CheckCircle2,
  Link2,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import type { Ticket } from '../../types/ticket';
import { TicketQueueFilterToolbar } from './components/TicketQueueFilterToolbar';
import { TicketQueueTable } from './components/TicketQueueTable';
import { TicketQueueKanbanBoard } from './components/TicketQueueKanbanBoard';
import { TicketResolveModal } from './components/TicketResolveModal';
import { TicketAssignModal } from './components/TicketAssignModal';
import { LinkTicketRequesterModal } from '../../components/tickets/LinkTicketRequesterModal';

interface PendingAssignment {
  ticketId: string;
  ticketCode: string;
  ticketTask: string;
  techName: string;
  techId: string;
}

export const TicketListsView: React.FC = () => {
  const currentUser = useAppStore((state) => state.currentUser);
  const tickets = useAppStore((state) => state.tickets);
  const searchQuery = useAppStore((state) => state.searchQuery);
  const setSearchQuery = useAppStore((state) => state.setSearchQuery);
  const queueFilter = useAppStore((state) => state.queueFilter);
  const setQueueFilter = useAppStore((state) => state.setQueueFilter);
  const locationFilter = useAppStore((state) => state.locationFilter);
  const setLocationFilter = useAppStore((state) => state.setLocationFilter);
  const claimTicketApi = useAppStore((state) => state.claimTicketApi);
  const fetchQueueApi = useAppStore((state) => state.fetchQueueApi);
  const fetchITMembers = useAppStore((state) => state.fetchITMembers);
  const fetchDictionaries = useAppStore((state) => state.fetchDictionaries);
  const isFetchingQueue = useAppStore((state) => state.isFetchingQueue);
  const assignTicket = useAppStore((state) => state.assignTicket);
  const itTeamMembers = useAppStore((state) => state.itTeamMembers);
  const setSelectedTicketId = useAppStore((state) => state.setSelectedTicketId);
  const setQuickIntakeOpen = useAppStore((state) => state.setQuickIntakeOpen);
  const setActiveView = useAppStore((state) => state.setActiveView);
  const copyTicketShareLink = useAppStore((state) => state.copyTicketShareLink);
  const setActiveWorkbenchTicketId = useAppStore((state) => state.setActiveWorkbenchTicketId);

  const [viewMode, setViewMode] = useState<'table' | 'kanban'>('table');
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [ticketToResolve, setTicketToResolve] = useState<Ticket | null>(null);
  const [ticketToLink, setTicketToLink] = useState<Ticket | null>(null);
  const [unlinkedOnly, setUnlinkedOnly] = useState(false);
  const [pendingAssignment, setPendingAssignment] = useState<PendingAssignment | null>(null);

  const currentTechName = currentUser?.name ?? 'Nathaniel D. Esguerra';
  const isAdmin = currentUser?.role === 'admin' || currentUser?.role === 'supervisor';
  const isReadOnlySupervisor = false;
  const canLinkRequester =
    currentUser?.role === 'it' || currentUser?.role === 'supervisor' || currentUser?.role === 'admin';
  const unlinkedCount = tickets.filter((t) => !t.requesterId).length;

  // Counts for tabs and kanban columns
  const openTickets = tickets.filter((t) => t.status === 'OPEN');
  const progTickets = tickets.filter((t) => t.status === 'PROG');
  const reslTickets = tickets.filter((t) => t.status === 'RESL');
  const clsdTickets = tickets.filter((t) => t.status === 'CLSD');

  const isMyActiveTicket = (t: Ticket) =>
    t.status === 'PROG' &&
    (isReadOnlySupervisor ||
      Boolean(t.workedById && currentUser?.id && t.workedById === currentUser.id) ||
      t.workedBy === currentTechName ||
      !t.workedBy);

  const myActiveCount = progTickets.filter(isMyActiveTicket).length;

  const matchesLocationAndSearch = (t: Ticket) => {
    if (unlinkedOnly && t.requesterId) {
      return false;
    }
    if (locationFilter !== 'ALL' && t.locationCode !== locationFilter) {
      return false;
    }
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      t.ticketCode.toLowerCase().includes(q) ||
      t.task.toLowerCase().includes(q) ||
      t.requestor.toLowerCase().includes(q) ||
      t.location.toLowerCase().includes(q) ||
      t.department.toLowerCase().includes(q) ||
      (t.description && t.description.toLowerCase().includes(q))
    );
  };

  // Filtered tickets for Table View
  const filteredTickets = tickets.filter((t) => {
    // 1. Tab filter
    if (queueFilter === 'OPEN' && t.status !== 'OPEN') return false;
    if (queueFilter === 'MY_ACTIVE' && !isMyActiveTicket(t)) {
      return false;
    }
    if (queueFilter === 'RESL' && t.status !== 'RESL') return false;
    if (queueFilter === 'CLSD' && t.status !== 'CLSD') return false;

    return matchesLocationAndSearch(t);
  });

  const kanbanOpenTickets = openTickets.filter(matchesLocationAndSearch);
  const kanbanProgTickets = progTickets.filter(matchesLocationAndSearch);
  const kanbanReslTickets = reslTickets.filter(matchesLocationAndSearch);

  const handleCopyVerification = async (e: React.MouseEvent, ticketCode: string) => {
    e.stopPropagation();
    const target = tickets.find((t) => t.ticketCode === ticketCode);
    const res = await copyTicketShareLink(ticketCode, target?.id);
    if (res.success) {
      setCopiedCode(ticketCode);
      setTimeout(() => setCopiedCode(null), 2000);
    }
  };

  useEffect(() => {
    fetchDictionaries();
    if (currentUser?.role === 'admin' || currentUser?.role === 'supervisor') {
      fetchITMembers();
    }
    fetchQueueApi();
  }, [fetchQueueApi, fetchITMembers, fetchDictionaries, currentUser?.role]);

  // @spec FR-QUEUE-02: Technician one-click ticket claiming opens drawer in place without workbench redirect
  const handleClaimAndWork = async (e: React.MouseEvent, ticket: Ticket) => {
    e.stopPropagation();
    const success = await claimTicketApi(ticket.id);
    if (success) {
      setActiveWorkbenchTicketId(ticket.id);
      setSelectedTicketId(ticket.id);
    }
  };

  const handleFocusWorkbench = (e: React.MouseEvent, ticket: Ticket) => {
    e.stopPropagation();
    setActiveWorkbenchTicketId(ticket.id);
    setActiveView('workbench');
  };

  const handleRequestAssign = (ticketId: string, techName: string, techId: string) => {
    const ticket = tickets.find((t) => t.id === ticketId);
    if (!ticket || ticket.status !== 'OPEN' || ticket.workedById || ticket.assigned_tech_id || ticket.workedBy) {
      return;
    }
    setPendingAssignment({
      ticketId,
      ticketCode: ticket?.ticketCode || 'Ticket',
      ticketTask: ticket?.task || '',
      techName,
      techId,
    });
  };

  const handleConfirmAssign = () => {
    if (!pendingAssignment) return;
    assignTicket(pendingAssignment.ticketId, pendingAssignment.techName, pendingAssignment.techId);
    setPendingAssignment(null);
  };

  return (
    <div className="space-y-4 pb-8 animate-fade-in">
      {/* Compact 4-Card Queue Metric Strip (Matches v3 Bento Aesthetic, Zero Dead Whitespace) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        {/* Card 1: Hero Orange Open Dispatch Pool */}
        <button
          type="button"
          onClick={() => setQueueFilter('OPEN')}
          className="text-left rounded-2xl bg-gradient-to-br from-orange-500 to-orange-600 text-white p-4 shadow-md relative overflow-hidden flex flex-col justify-between animate-card-in stagger-1 card-hover-lift press-fx"
        >
          <div className="w-20 h-20 rounded-full bg-white/10 absolute -right-5 -bottom-5 pointer-events-none" />
          <div className="flex items-center justify-between gap-2 relative z-10">
            <span className="text-[11px] font-bold uppercase tracking-wider text-orange-100">
              Open Dispatch Pool
            </span>
            <Inbox className="w-4 h-4 text-orange-100 shrink-0" />
          </div>
          <div className="flex items-baseline justify-between gap-2 mt-2 relative z-10">
            <span className="text-2xl font-extrabold tabular-nums">{openTickets.length}</span>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-black/20 text-orange-50">
              {openTickets.length > 0 ? 'Ready to claim' : 'Pool clear'}
            </span>
          </div>
        </button>

        {/* Card 2: Active In Progress */}
        <button
          type="button"
          onClick={() => setQueueFilter('MY_ACTIVE')}
          className="text-left rounded-2xl bg-surface border border-line hover:border-orange-300 p-4 shadow-card flex flex-col justify-between animate-card-in stagger-2 card-hover-lift press-fx"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-ink-subtle">
              Active Bench
            </span>
            <Wrench className="w-4 h-4 text-indigo-600 shrink-0" />
          </div>
          <div className="flex items-baseline justify-between gap-2 mt-2">
            <span className="text-2xl font-extrabold text-ink tabular-nums">{progTickets.length}</span>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700 dark:text-indigo-400">
              <span className="w-1.5 h-1.5 rounded-full bg-indigo-600 animate-pulse" />
              {isReadOnlySupervisor ? `${progTickets.length} active` : `${myActiveCount} assigned`}
            </span>
          </div>
        </button>

        {/* Card 3: Pending Employee Verification */}
        <button
          type="button"
          onClick={() => setQueueFilter('RESL')}
          className="text-left rounded-2xl bg-surface border border-line hover:border-orange-300 p-4 shadow-card flex flex-col justify-between animate-card-in stagger-3 card-hover-lift press-fx"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-ink-subtle">
              Pending Sign-Off
            </span>
            <Clock className="w-4 h-4 text-amber-600 shrink-0" />
          </div>
          <div className="flex items-baseline justify-between gap-2 mt-2">
            <span className="text-2xl font-extrabold text-ink tabular-nums">{reslTickets.length}</span>
            <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">
              1h auto-close SLA
            </span>
          </div>
        </button>

        {/* Card 4: Verified Closed */}
        <button
          type="button"
          onClick={() => setQueueFilter('CLSD')}
          className="text-left rounded-2xl bg-surface border border-line hover:border-orange-300 p-4 shadow-card flex flex-col justify-between animate-card-in stagger-4 card-hover-lift press-fx"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-ink-subtle">
              Verified Closed
            </span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          </div>
          <div className="flex items-baseline justify-between gap-2 mt-2">
            <span className="text-2xl font-extrabold text-ink tabular-nums">{clsdTickets.length}</span>
            <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
              {tickets.length > 0
                ? `${Math.round(((reslTickets.length + clsdTickets.length) / tickets.length) * 100)}% resolved`
                : '0% resolved'}
            </span>
          </div>
        </button>
      </div>

      {/* Slim Action & View Switcher Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-ink-subtle font-medium">
          <span className="w-1 h-4 rounded-full bg-orange-500" />
          <span>
            Showing <strong className="text-ink tabular-nums">{filteredTickets.length}</strong> of{' '}
            <strong className="text-ink tabular-nums">{tickets.length}</strong> dispatches across terminals
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canLinkRequester && (
            <button
              type="button"
              onClick={() => setUnlinkedOnly((v) => !v)}
              aria-pressed={unlinkedOnly}
              className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl border text-xs font-bold transition-colors press-fx ${
                unlinkedOnly
                  ? 'bg-amber-500 text-white border-amber-500 shadow-xs'
                  : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30 dark:hover:bg-amber-500/25'
              }`}
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>Unlinked Only ({unlinkedCount})</span>
            </button>
          )}

          {/* View Mode Switcher: Table vs 3-Col Kanban */}
          <div className="inline-flex items-center bg-surface p-1 rounded-xl border border-line shadow-2xs">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold transition-all duration-150 ${
                viewMode === 'table'
                  ? 'bg-orange-500 text-white shadow-xs'
                  : 'text-ink-subtle hover:text-ink'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>Table View</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('kanban')}
              className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold transition-all duration-150 ${
                viewMode === 'kanban'
                  ? 'bg-orange-500 text-white shadow-xs'
                  : 'text-ink-subtle hover:text-ink'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>3-Col Kanban</span>
            </button>
          </div>

          <button
            type="button"
            disabled={isFetchingQueue}
            onClick={() => fetchQueueApi()}
            className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl bg-surface hover:bg-canvas text-ink border border-line text-xs font-bold shadow-2xs transition-colors press-fx"
            title="Refresh queue from server"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-ink-subtle ${isFetchingQueue ? 'animate-spin text-orange-500' : ''}`} />
            <span>{isFetchingQueue ? 'Syncing...' : 'Refresh'}</span>
          </button>

          {!isReadOnlySupervisor && (
            <button
              type="button"
              onClick={() => setQuickIntakeOpen(true)}
              className="w-full sm:w-auto flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold shadow-xs transition-colors press-fx"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Walk-in / Viber Intake</span>
            </button>
          )}
        </div>
      </div>

      <TicketQueueFilterToolbar
        filterTab={queueFilter}
        onSelectFilterTab={setQueueFilter}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        locationFilter={locationFilter}
        onLocationFilterChange={setLocationFilter}
        ticketCounts={{
          all: tickets.length,
          open: openTickets.length,
          myActive: myActiveCount,
          resl: reslTickets.length,
          clsd: clsdTickets.length,
        }}
      />

      {/* VIEW 1: DATA TABLE VIEW */}
      {viewMode === 'table' ? (
        <TicketQueueTable
          tickets={filteredTickets}
          isAdmin={isAdmin}
          isReadOnly={isReadOnlySupervisor}
          itTeamMembers={itTeamMembers}
          copiedCode={copiedCode}
          onSelectTicket={setSelectedTicketId}
          onClaimAndWork={handleClaimAndWork}
          onFocusWorkbench={handleFocusWorkbench}
          onResolveTicket={(e, ticket) => {
            e.stopPropagation();
            setTicketToResolve(ticket);
          }}
          onCopyVerification={handleCopyVerification}
          onAssignTicket={handleRequestAssign}
          onLinkRequester={canLinkRequester ? (ticket) => setTicketToLink(ticket) : undefined}
        />
      ) : (
        /* VIEW 2: 3-COLUMN KANBAN BOARD */
        <TicketQueueKanbanBoard
          openTickets={kanbanOpenTickets}
          progTickets={kanbanProgTickets}
          reslTickets={kanbanReslTickets}
          isAdmin={isAdmin}
          isReadOnly={isReadOnlySupervisor}
          itTeamMembers={itTeamMembers}
          copiedCode={copiedCode}
          onSelectTicket={setSelectedTicketId}
          onClaimAndWork={handleClaimAndWork}
          onFocusWorkbench={handleFocusWorkbench}
          onResolveTicket={(ticket) => setTicketToResolve(ticket)}
          onCopyVerification={handleCopyVerification}
          onAssignTicket={handleRequestAssign}
        />
      )}

      {/* Quick Resolve Confirmation Modal */}
      <TicketResolveModal
        ticket={ticketToResolve}
        onClose={() => setTicketToResolve(null)}
      />

      {/* Ticket Assignment Confirmation Modal */}
      <TicketAssignModal
        isOpen={pendingAssignment !== null}
        ticketCode={pendingAssignment?.ticketCode || ''}
        ticketTask={pendingAssignment?.ticketTask || ''}
        techName={pendingAssignment?.techName || ''}
        onConfirm={handleConfirmAssign}
        onCancel={() => setPendingAssignment(null)}
      />

      <LinkTicketRequesterModal
        ticket={ticketToLink}
        onClose={() => setTicketToLink(null)}
        onLinked={() => fetchQueueApi()}
      />
    </div>
  );
};
