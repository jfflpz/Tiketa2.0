// @spec UI-TEAM-01: IT Support Specialist Roster, Employee Directory & Account Governance
import React, { useCallback, useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { UserPlus, Plus, Briefcase, Fingerprint, Clock, Search, Loader2, ShieldCheck, UserCheck, ArrowUpRight, Copy, Check, GitMerge, Sparkles } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import type { TeamMember } from '../../types/team';
import type { EmployeeProfile } from '../../types';
import { IncompleteCredentialsBanner } from '../../components/common/IncompleteCredentialsBanner';
import { IncompleteCredentialsDrawer } from '../overview/components/IncompleteCredentialsDrawer';
import { TeamKpiSummaryCards } from './components/TeamKpiSummaryCards';
import { ITStaffTable } from './components/ITStaffTable';
import { VerifiedEmployeeTable } from './components/VerifiedEmployeeTable';
import { TechnicianActivityFeed } from './components/TechnicianActivityFeed';
import { CreateITStaffModal } from './components/CreateITStaffModal';
import { EditITStaffModal } from './components/EditITStaffModal';
import { AddEmployeeModal } from './components/AddEmployeeModal';
import { EditEmployeeModal } from './components/EditEmployeeModal';
import { PromoteRequesterModal } from './components/PromoteRequesterModal';
import { RegisterNonEmployeeModal } from './components/RegisterNonEmployeeModal';
import { MergeDuplicatesModal } from './components/MergeDuplicatesModal';
import { PendingApprovalsQueue } from './components/PendingApprovalsQueue';
import { accountRequestsApi, directoryApi, type EmployeeCreateInput, type IncompleteSummaryOut, type RequesterItem } from '../../api/client';
import { hasPermission } from '../../utils/permissions';
import { normalizeApiError } from '../../utils/errorUtils';

export const TeamAdministrationView: React.FC = () => {
  const itTeamMembers = useAppStore((state) => state.itTeamMembers);
  const fetchITMembers = useAppStore((state) => state.fetchITMembers);
  const updateITMemberApi = useAppStore((state) => state.updateITMemberApi);
  const deactivateITMemberApi = useAppStore((state) => state.deactivateITMemberApi);

  const verifiedEmployeesList = useAppStore((state) => state.verifiedEmployeesList);
  const fetchEmployees = useAppStore((state) => state.fetchEmployees);
  const nonEmployeesList = useAppStore((state) => state.nonEmployeesList);
  const fetchNonEmployees = useAppStore((state) => state.fetchNonEmployees);
  const promoteRequesterApi = useAppStore((state) => state.promoteRequesterApi);
  const createEmployeeApi = useAppStore((state) => state.createEmployeeApi);
  const createEmployeeProposalApi = useAppStore((state) => state.createEmployeeProposalApi);
  const autoCreateUnlinkedApi = useAppStore((state) => state.autoCreateUnlinkedApi);
  const updateEmployeeApi = useAppStore((state) => state.updateEmployeeApi);
  const deactivateEmployeeApi = useAppStore((state) => state.deactivateEmployeeApi);

  const serverDictionaries = useAppStore((state) => state.serverDictionaries);
  const fetchDictionaries = useAppStore((state) => state.fetchDictionaries);
  const isLoadingTeam = useAppStore((state) => state.isLoadingTeam);

  const tickets = useAppStore((state) => state.tickets);
  const fetchQueueApi = useAppStore((state) => state.fetchQueueApi);
  const setSelectedTicketId = useAppStore((state) => state.setSelectedTicketId);
  const setActiveView = useAppStore((state) => state.setActiveView);
  const currentUser = useAppStore((state) => state.currentUser);
  const addToast = useAppStore((state) => state.addToast);

  const [activeTab, setActiveTab] = useState<'IT_STAFF' | 'EMPLOYEES' | 'NON_EMPLOYEES' | 'ACTIVITY' | 'APPROVALS'>('IT_STAFF');
  const [employeeSearch, setEmployeeSearch] = useState('');
  const [employeeCompanyFilter, setEmployeeCompanyFilter] = useState('ALL');
  const [employeeDeptFilter, setEmployeeDeptFilter] = useState('ALL');
  const [employeeLocationFilter, setEmployeeLocationFilter] = useState('ALL');
  const [employeeStatusFilter, setEmployeeStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');
  const [employeeMissingEmailOnly, setEmployeeMissingEmailOnly] = useState(false);
  const [nonEmployeeSearch, setNonEmployeeSearch] = useState('');
  const [nonEmployeeMissingEmailOnly, setNonEmployeeMissingEmailOnly] = useState(false);
  const [itSearch, setItSearch] = useState('');
  // Modals state
  const [isAddITModalOpen, setAddITModalOpen] = useState(false);
  const [isEditITModalOpen, setEditITModalOpen] = useState(false);
  const [selectedITMemberForEdit, setSelectedITMemberForEdit] = useState<TeamMember | null>(null);

  const [isAddEmployeeModalOpen, setAddEmployeeModalOpen] = useState(false);
  const [isRegisterNEModalOpen, setRegisterNEModalOpen] = useState(false);
  const [isEditEmployeeModalOpen, setEditEmployeeModalOpen] = useState(false);
  const [selectedEmployeeForEdit, setSelectedEmployeeForEdit] = useState<EmployeeProfile | null>(null);
  const [isPromoteModalOpen, setPromoteModalOpen] = useState(false);
  const [selectedRequesterForPromote, setSelectedRequesterForPromote] = useState<RequesterItem | null>(null);
  const [isMergeDuplicatesOpen, setMergeDuplicatesOpen] = useState(false);
  const [isAutoCreatingUnlinked, setAutoCreatingUnlinked] = useState(false);
  const [duplicateCount, setDuplicateCount] = useState(0);
  const [incompleteSummary, setIncompleteSummary] = useState<IncompleteSummaryOut | null>(null);
  const [isCredentialsDrawerOpen, setCredentialsDrawerOpen] = useState(false);
  const [createdCredential, setCreatedCredential] = useState<{
    username: string;
    fullName: string;
    temporaryPassword: string;
  } | null>(null);
  const [hasCopiedCreatedPwd, setHasCopiedCreatedPwd] = useState(false);

  const canManageCredentials =
    currentUser?.role === 'it' || currentUser?.role === 'supervisor' || currentUser?.role === 'admin';
  const isSupervisorOrAdmin =
    currentUser?.role === 'admin' || currentUser?.role === 'supervisor';
  const canManageTeam = hasPermission(currentUser, 'team:manage');

  const loadDuplicateCount = useCallback(async () => {
    if (!isSupervisorOrAdmin || !directoryApi.listDuplicateCandidates) {
      setDuplicateCount(0);
      return;
    }
    try {
      const pairs = await directoryApi.listDuplicateCandidates(100);
      setDuplicateCount(Array.isArray(pairs) ? pairs.length : 0);
    } catch {
      // Ignore transient errors
    }
  }, [isSupervisorOrAdmin]);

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
      // Ignore transient/mocked errors cleanly
    }
  }, [canManageCredentials]);

  // Load real database records on mount
  useEffect(() => {
    fetchDictionaries();
    fetchITMembers();
    fetchEmployees();
    fetchNonEmployees();
    fetchQueueApi();
    loadIncompleteSummary();
    void loadDuplicateCount();
  }, [fetchDictionaries, fetchITMembers, fetchEmployees, fetchNonEmployees, fetchQueueApi, loadIncompleteSummary, loadDuplicateCount]);

  // Operational metrics
  const activeTechCount = itTeamMembers.filter((m) => m.status === 'active').length;
  const inProgressTicketsCount = tickets.filter((t) => t.status === 'PROG').length;
  const closedTicketsCount = tickets.filter((t) => t.status === 'CLSD' || t.status === 'RESL').length;

  const uniqueCompanies = useMemo(() => {
    const set = new Set<string>();
    verifiedEmployeesList.forEach((e) => { if (e.company_name) set.add(e.company_name); });
    return Array.from(set).sort();
  }, [verifiedEmployeesList]);

  const uniqueDepartments = useMemo(() => {
    const set = new Set<string>();
    verifiedEmployeesList.forEach((e) => { if (e.department_name) set.add(e.department_name); });
    return Array.from(set).sort();
  }, [verifiedEmployeesList]);

  const uniqueLocations = useMemo(() => {
    const set = new Set<string>();
    verifiedEmployeesList.forEach((e) => { if (e.location_name) set.add(e.location_name); });
    return Array.from(set).sort();
  }, [verifiedEmployeesList]);

  const hasActiveEmployeeFilters = Boolean(
    employeeSearch.trim() ||
    employeeCompanyFilter !== 'ALL' ||
    employeeDeptFilter !== 'ALL' ||
    employeeLocationFilter !== 'ALL' ||
    employeeStatusFilter !== 'ALL' ||
    employeeMissingEmailOnly
  );

  const handleResetEmployeeFilters = () => {
    setEmployeeSearch('');
    setEmployeeCompanyFilter('ALL');
    setEmployeeDeptFilter('ALL');
    setEmployeeLocationFilter('ALL');
    setEmployeeStatusFilter('ALL');
    setEmployeeMissingEmailOnly(false);
  };

  const missingEmployeeEmailCount = useMemo(
    () => verifiedEmployeesList.filter((e) => !e.email).length,
    [verifiedEmployeesList]
  );

  const filteredEmployees = verifiedEmployeesList.filter((e) => {
    if (employeeCompanyFilter !== 'ALL' && e.company_name !== employeeCompanyFilter) {
      return false;
    }
    if (employeeDeptFilter !== 'ALL' && e.department_name !== employeeDeptFilter) {
      return false;
    }
    if (employeeLocationFilter !== 'ALL' && e.location_name !== employeeLocationFilter) {
      return false;
    }
    if (employeeStatusFilter === 'ACTIVE' && e.is_active === false) {
      return false;
    }
    if (employeeStatusFilter === 'INACTIVE' && e.is_active !== false) {
      return false;
    }
    if (employeeMissingEmailOnly && Boolean(e.email)) {
      return false;
    }
    const q = employeeSearch.toLowerCase().trim();
    if (!q) return true;
    return (
      e.employee_id.toLowerCase().includes(q) ||
      e.full_name.toLowerCase().includes(q) ||
      (e.email ?? '').toLowerCase().includes(q) ||
      e.company_name.toLowerCase().includes(q) ||
      e.department_name.toLowerCase().includes(q) ||
      e.location_name.toLowerCase().includes(q)
    );
  });

  const dictionaryNameMaps = useMemo(() => {
    const companies = new Map(serverDictionaries?.companies.map((c) => [c.id, c.name]) ?? []);
    const locations = new Map(serverDictionaries?.locations.map((l) => [l.id, l.name]) ?? []);
    const departments = new Map(serverDictionaries?.departments.map((d) => [d.id, d.name]) ?? []);
    return { companies, locations, departments };
  }, [serverDictionaries]);

  const missingNonEmployeeEmailCount = useMemo(
    () => nonEmployeesList.filter((r) => !r.email).length,
    [nonEmployeesList]
  );

  const filteredNonEmployees = useMemo(() => {
    const q = nonEmployeeSearch.toLowerCase().trim();
    return nonEmployeesList.filter((r) => {
      if (nonEmployeeMissingEmailOnly && Boolean(r.email)) {
        return false;
      }
      if (!q) return true;
      return (
        r.full_name.toLowerCase().includes(q) ||
        (r.external_ref ?? '').toLowerCase().includes(q) ||
        (r.email ?? '').toLowerCase().includes(q)
      );
    });
  }, [nonEmployeesList, nonEmployeeMissingEmailOnly, nonEmployeeSearch]);

  const filteredITStaff = itTeamMembers.filter((m) => {
    const q = itSearch.toLowerCase().trim();
    if (!q) return true;
    return (
      m.name.toLowerCase().includes(q) ||
      (m.username && m.username.toLowerCase().includes(q)) ||
      m.email.toLowerCase().includes(q) ||
      (m.role ? m.role.toLowerCase().includes(q) : false) ||
      m.primaryLocation.toLowerCase().includes(q) ||
      m.department.toLowerCase().includes(q)
    );
  });

  // Combine authoritative server metrics with reactive client ticket mutations
  const itStaffWithLiveMetrics = useMemo(() => {
    return filteredITStaff.map((m) => {
        const userTickets = tickets.filter(
          (t) =>
            t.assigned_tech_id === m.id ||
            t.workedById === m.id ||
            Boolean(t.collaborator_ids?.includes(m.id)) ||
            (t.workedBy && t.workedBy.toLowerCase() === m.name.toLowerCase())
        );
      const clientClosed = userTickets.filter(
        (t) => t.status === 'CLSD' || t.status === 'RESL'
      ).length;
      const clientActive = userTickets.filter((t) => t.status === 'PROG').length;

      return {
        ...m,
        ticketsClosed: Math.max(m.ticketsClosed, clientClosed),
        activeTickets: Math.max(m.activeTickets, clientActive),
      };
    });
  }, [filteredITStaff, tickets]);

  return (
    <div className="space-y-4 pb-8 animate-fade-in">
      <h1 className="sr-only">IT Team &amp; Accounts</h1>

      {canManageCredentials && (
        <IncompleteCredentialsBanner
          summary={incompleteSummary}
          canManageTeam={canManageTeam}
          onCompleteEmails={() => {
            setActiveTab('EMPLOYEES');
            setEmployeeMissingEmailOnly(true);
            setCredentialsDrawerOpen(true);
          }}
          onReviewUnlinked={() => setActiveView('joblogs')}
          onReviewNonEmployees={() => setActiveTab('NON_EMPLOYEES')}
        />
      )}

      {/* Top Operational IT KPI Cards */}
      <TeamKpiSummaryCards
        itStaffCount={itTeamMembers.length}
        activeTechCount={activeTechCount}
        inProgressTicketsCount={inProgressTicketsCount}
        closedTicketsCount={closedTicketsCount}
        verifiedEmployeesCount={verifiedEmployeesList.length}
      />

      {/* Segmented Controls, Search & Primary Actions Bar */}
      <div className="bg-surface border border-line rounded-2xl p-3 shadow-card flex flex-col xl:flex-row xl:items-center justify-between gap-3 animate-card-in stagger-2">
        <div className="flex items-center gap-1.5 overflow-x-auto p-1 rounded-xl bg-canvas border border-line">
          <button
            type="button"
            onClick={() => setActiveTab('IT_STAFF')}
            className={`py-1.5 px-3 rounded-lg text-xs font-bold transition-all press-fx flex items-center gap-1.5 whitespace-nowrap ${
              activeTab === 'IT_STAFF'
                ? 'bg-orange-500 text-white shadow-xs'
                : 'text-ink-subtle hover:text-ink'
            }`}
          >
            <Briefcase className="w-3.5 h-3.5" />
            <span>IT Specialists Roster ({itTeamMembers.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('EMPLOYEES')}
            className={`py-1.5 px-3 rounded-lg text-xs font-bold transition-all press-fx flex items-center gap-1.5 whitespace-nowrap ${
              activeTab === 'EMPLOYEES'
                ? 'bg-orange-500 text-white shadow-xs'
                : 'text-ink-subtle hover:text-ink'
            }`}
          >
            <Fingerprint className="w-3.5 h-3.5" />
            <span>Verified Employee Profiles ({verifiedEmployeesList.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('NON_EMPLOYEES')}
            className={`py-1.5 px-3 rounded-lg text-xs font-bold transition-all press-fx flex items-center gap-1.5 whitespace-nowrap ${
              activeTab === 'NON_EMPLOYEES'
                ? 'bg-orange-500 text-white shadow-xs'
                : 'text-ink-subtle hover:text-ink'
            }`}
          >
            <UserCheck className="w-3.5 h-3.5" />
            <span>Non-Employees (NE) ({nonEmployeesList.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('APPROVALS')}
            className={`py-1.5 px-3 rounded-lg text-xs font-bold transition-all press-fx flex items-center gap-1.5 whitespace-nowrap ${
              activeTab === 'APPROVALS'
                ? 'bg-orange-500 text-white shadow-xs'
                : 'text-ink-subtle hover:text-ink'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Proposals &amp; Approvals</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('ACTIVITY')}
            className={`py-1.5 px-3 rounded-lg text-xs font-bold transition-all press-fx flex items-center gap-1.5 whitespace-nowrap ${
              activeTab === 'ACTIVITY'
                ? 'bg-orange-500 text-white shadow-xs'
                : 'text-ink-subtle hover:text-ink'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>Recent Technician Activity</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeTab === 'IT_STAFF' && (
            <div className="relative flex-1 sm:w-52 min-w-[160px]">
              <Search className="w-3.5 h-3.5 text-ink-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={itSearch}
                onChange={(e) => setItSearch(e.target.value)}
                placeholder="Search specialists..."
                className="w-full pl-8 pr-3 py-1.5 bg-canvas border border-line rounded-xl text-xs text-ink placeholder:text-ink-faint focus:outline-none focus:border-orange-500 transition-colors"
              />
            </div>
          )}

      

          {activeTab === 'EMPLOYEES' ? (
            <button
              type="button"
              onClick={() => setAddEmployeeModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold shadow-sm transition-colors press-fx"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Employee</span>
            </button>
          ) : activeTab === 'NON_EMPLOYEES' ? (
            <>
              {isSupervisorOrAdmin && (
                <>
                  <button
                    type="button"
                    disabled={isAutoCreatingUnlinked}
                    onClick={async () => {
                      setAutoCreatingUnlinked(true);
                      try {
                        const res = await autoCreateUnlinkedApi();
                        if (res) {
                          void loadIncompleteSummary();
                          void loadDuplicateCount();
                        }
                      } finally {
                        setAutoCreatingUnlinked(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 dark:bg-surface dark:border dark:border-line dark:hover:bg-canvas text-white dark:text-ink text-xs font-bold shadow-sm transition-colors press-fx disabled:opacity-60"
                    title="Scan unlinked historical job logs and auto-create provisional NE-ID profiles for exact unique names"
                  >
                    {isAutoCreatingUnlinked ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                    )}
                    <span>
                      {isAutoCreatingUnlinked
                        ? 'Scanning...'
                        : `Auto-Create Unlinked${incompleteSummary?.unlinked_tickets ? ` (${incompleteSummary.unlinked_tickets})` : ''}`}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMergeDuplicatesOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 dark:hover:bg-amber-900/50 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-800 text-xs font-bold transition-colors press-fx"
                  >
                    <GitMerge className="w-3.5 h-3.5" />
                    <span>Review Duplicates ({duplicateCount})</span>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setRegisterNEModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold shadow-sm transition-colors press-fx"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Register Non-Employee</span>
              </button>
            </>
          ) : activeTab === 'IT_STAFF' ? (
            <>
              <button
                type="button"
                onClick={() => setAddITModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold shadow-sm transition-colors press-fx"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Create IT Account</span>
              </button>

              <button
                type="button"
                aria-label="Add Employee Profile"
                title="Add Employee Profile"
                onClick={() => setAddEmployeeModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 dark:bg-surface dark:border dark:border-line dark:hover:bg-canvas text-white dark:text-ink text-xs font-bold shadow-sm transition-colors press-fx"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </>
          ) : null}
        </div>
      </div>

      {isLoadingTeam && itTeamMembers.length === 0 ? (
        <div className="bg-surface border border-line rounded-2xl p-12 text-center space-y-3 shadow-card">
          <Loader2 className="w-8 h-8 text-orange-500 animate-spin mx-auto" />
          <p className="text-xs font-semibold text-ink-subtle">Loading accounts from backend database...</p>
        </div>
      ) : (
        <>
          {/* TAB 1: IT SUPPORT SPECIALISTS ROSTER */}
          {activeTab === 'IT_STAFF' && (
            <ITStaffTable
              staff={itStaffWithLiveMetrics}
              currentUserEmail={currentUser?.email}
              onEditMember={(member) => {
                setSelectedITMemberForEdit(member);
                setEditITModalOpen(true);
              }}
              onDeleteMember={(id, name) => {
                deactivateITMemberApi(id, name);
              }}
            />
          )}

          {/* TAB 2: VERIFIED EMPLOYEE DIRECTORY */}
          {activeTab === 'EMPLOYEES' && (
            <VerifiedEmployeeTable
              employees={filteredEmployees}
              onOpenAddModal={() => setAddEmployeeModalOpen(true)}
              onEditEmployee={(emp) => {
                setSelectedEmployeeForEdit(emp);
                setEditEmployeeModalOpen(true);
              }}
              onDeleteEmployee={(empId, name) => {
                deactivateEmployeeApi(empId, name);
              }}
              employeeSearch={employeeSearch}
              onSearchChange={setEmployeeSearch}
              companyFilter={employeeCompanyFilter}
              onCompanyFilterChange={setEmployeeCompanyFilter}
              departmentFilter={employeeDeptFilter}
              onDepartmentFilterChange={setEmployeeDeptFilter}
              locationFilter={employeeLocationFilter}
              onLocationFilterChange={setEmployeeLocationFilter}
              statusFilter={employeeStatusFilter}
              onStatusFilterChange={setEmployeeStatusFilter}
              missingEmailOnly={employeeMissingEmailOnly}
              onMissingEmailOnlyChange={setEmployeeMissingEmailOnly}
              missingEmailCount={missingEmployeeEmailCount}
              companiesList={uniqueCompanies}
              departmentsList={uniqueDepartments}
              locationsList={uniqueLocations}
              hasActiveFilters={hasActiveEmployeeFilters}
              onResetFilters={handleResetEmployeeFilters}
            />
          )}

          {/* TAB 2B: NON-EMPLOYEE REQUESTERS & ADMIN PROMOTION */}
          {activeTab === 'NON_EMPLOYEES' && (
            <div className="bg-white border border-[#ECEEF2] rounded-3xl p-5 shadow-card space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#ECEEF2]">
                <div>
                  <h2 className="text-sm font-bold text-ink">
                    Non-Employee &amp; Part-Time Requesters ({filteredNonEmployees.length})
                  </h2>
                  <p className="text-xs text-zinc-500">
                    NE-ID requesters that can be promoted cleanly when assigned a regular HR Employee ID
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative min-w-[200px]">
                    <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={nonEmployeeSearch}
                      onChange={(e) => setNonEmployeeSearch(e.target.value)}
                      placeholder="Search NE ref, name, or email..."
                      className="w-full pl-8 pr-3 py-1.5 bg-[#F8F9FA] border border-[#ECEEF2] rounded-xl text-xs text-ink focus:outline-none
                      focus:border-orange-500"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setNonEmployeeMissingEmailOnly((v) => !v)}
                    aria-pressed={nonEmployeeMissingEmailOnly}
                    className={`py-1.5 px-2.5 rounded-xl text-xs font-bold border transition-colors ${
                      nonEmployeeMissingEmailOnly
                        ? 'bg-amber-500 text-white border-amber-500'
                        : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                    }`}
                  >
                    Missing Email Only ({missingNonEmployeeEmailCount})
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#F8F9FA] text-zinc-500 text-[11px] font-semibold border-y border-[#ECEEF2]">
                      <th className="py-2.5 px-3">NE Reference</th>
                      <th className="py-2.5 px-3">Full Name</th>
                      <th className="py-2.5 px-3">Email</th>
                      <th className="py-2.5 px-3">Company</th>
                      <th className="py-2.5 px-3">Location</th>
                      <th className="py-2.5 px-3">Department</th>
                      <th className="py-2.5 px-3 text-right">Regularization</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECEEF2]">
                    {filteredNonEmployees.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-zinc-400 text-xs font-semibold">
                          No non-employee requesters match the current filter.
                        </td>
                      </tr>
                    ) : (
                      filteredNonEmployees.map((req) => (
                        <tr key={req.id} className="hover:bg-orange-50/40 transition-colors">
                          <td className="py-3 px-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono font-bold text-xs px-2 py-0.5 rounded-lg bg-zinc-900 text-white">
                                {req.external_ref || 'NE'}
                              </span>
                              {req.is_id_pending && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-800">
                                  Pending HR ID
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-3 font-bold text-ink">{req.full_name}</td>
                          <td className="py-3 px-3">
                            {req.email ? (
                              <span className="font-mono text-zinc-500">{req.email}</span>
                            ) : (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700
                              border border-amber-200">
                                Missing email
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-zinc-700">
                            {dictionaryNameMaps.companies.get(req.company_id) || '—'}
                          </td>
                          <td className="py-3 px-3 text-zinc-700">
                            {dictionaryNameMaps.locations.get(req.location_id) || '—'}
                          </td>
                          <td className="py-3 px-3 text-zinc-700">
                            {dictionaryNameMaps.departments.get(req.department_id) || '—'}
                          </td>
                          <td className="py-3 px-3 text-right">
                            {currentUser?.role === 'admin' || currentUser?.role === 'supervisor' ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedRequesterForPromote(req);
                                  setPromoteModalOpen(true);
                                }}
                                className="py-1 px-2.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-[11px] font-bold inline-flex
                                items-center gap-1 transition-colors"
                              >
                                <ArrowUpRight className="w-3 h-3" />
                                <span>Promote to Employee</span>
                              </button>
                            ) : (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-zinc-100
                              text-zinc-500">
                                Admin only
                              </span>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 3: RECENT TECHNICIAN ACTIVITY */}
          {activeTab === 'ACTIVITY' && (
            <TechnicianActivityFeed
              tickets={tickets}
              onSelectTicket={setSelectedTicketId}
              onOpenQueue={() => setActiveView('tickets')}
            />
          )}

          {/* TAB 4: ACCOUNT PROPOSALS & SUPERVISOR APPROVALS */}
          {activeTab === 'APPROVALS' && (
            <PendingApprovalsQueue />
          )}
        </>
      )}

      {/* MODAL 1: CREATE IT SPECIALIST ACCOUNT */}
      <CreateITStaffModal
        isOpen={isAddITModalOpen}
        onClose={() => setAddITModalOpen(false)}
        onSubmit={async (data) => {
          try {
            const created = await accountRequestsApi.create({
              username: data.username || undefined,
              email: data.email,
              full_name: data.name,
              role: data.systemRole,
              department: data.department || undefined,
              location_id: data.locationId,
            });
            const assignedUsername = created?.username || data.username;
            const hasCollision =
              Boolean((created as { collision?: boolean })?.collision) ||
              (!data.username && Boolean(assignedUsername && /\d+$/.test(assignedUsername)));
            if (created?.status === 'approved') {
              await fetchITMembers();
              addToast(
                'Account Created',
                assignedUsername
                  ? `Account @${assignedUsername} activated immediately.`
                  : 'Account activated immediately.',
                'success'
              );
              if (created.temporary_password) {
                setCreatedCredential({
                  username: assignedUsername || created.username,
                  fullName: created.full_name || data.name,
                  temporaryPassword: created.temporary_password,
                });
                setHasCopiedCreatedPwd(false);
              }
              setActiveTab('IT_STAFF');
            } else {
              addToast(
                'Proposal Submitted',
                assignedUsername
                  ? `Account proposal for @${assignedUsername} submitted. Awaiting supervisor approval.`
                  : 'Account proposal submitted. Awaiting supervisor approval.',
                'success'
              );
              setActiveTab('APPROVALS');
            }
            return assignedUsername ? { username: assignedUsername, collision: hasCollision } : true;
          } catch (err: any) {
            if (err?.response?.status === 409) {
              const conflictMsg = 'A staff member or pending proposal with this username or email already exists.';
              addToast('Proposal Conflict', conflictMsg, 'warning');
              throw new Error(conflictMsg);
            }
            const msg = normalizeApiError(err, 'Failed to submit account proposal');
            addToast('Submission Failed', msg, 'warning');
            throw new Error(msg);
          }
        }}
      />

      {/* MODAL 2: EDIT IT SPECIALIST ACCOUNT */}
      <EditITStaffModal
        isOpen={isEditITModalOpen}
        onClose={() => {
          setEditITModalOpen(false);
          setSelectedITMemberForEdit(null);
        }}
        member={selectedITMemberForEdit}
        onSubmit={async (id, data) => {
          return await updateITMemberApi(id, data);
        }}
      />

      {/* MODAL 3: ADD EMPLOYEE PROFILE */}
      <AddEmployeeModal
        isOpen={isAddEmployeeModalOpen}
        onClose={() => setAddEmployeeModalOpen(false)}
        onSubmit={async (data) => {
          if (data.is_id_pending) {
            const created = await createEmployeeProposalApi(data);
            if (created) {
              void loadIncompleteSummary();
              void loadDuplicateCount();
              return true;
            }
            return false;
          }
          const ok = await createEmployeeApi(data as EmployeeCreateInput);
          if (ok) {
            void loadDuplicateCount();
          }
          return ok;
        }}
      />

      {/* MODAL 4: EDIT EMPLOYEE PROFILE */}
      <EditEmployeeModal
        isOpen={isEditEmployeeModalOpen}
        onClose={() => {
          setEditEmployeeModalOpen(false);
          setSelectedEmployeeForEdit(null);
        }}
        employee={selectedEmployeeForEdit}
        onSubmit={async (id, data) => {
          return await updateEmployeeApi(id, data);
        }}
      />

      {/* MODAL 5: PROMOTE NON-EMPLOYEE TO REGULAR EMPLOYEE (ADMIN & SUPERVISOR) */}
      <PromoteRequesterModal
        isOpen={isPromoteModalOpen}
        onClose={() => {
          setPromoteModalOpen(false);
          setSelectedRequesterForPromote(null);
        }}
        requester={selectedRequesterForPromote}
        onSubmit={async (requesterId, payload) => {
          const res = await promoteRequesterApi(requesterId, payload);
          if (res) {
            loadIncompleteSummary();
            void loadDuplicateCount();
          }
          return res;
        }}
      />

      <MergeDuplicatesModal
        isOpen={isMergeDuplicatesOpen}
        onClose={() => setMergeDuplicatesOpen(false)}
        onChanged={() => {
          void loadIncompleteSummary();
          void loadDuplicateCount();
        }}
      />

      <RegisterNonEmployeeModal
        isOpen={isRegisterNEModalOpen}
        onClose={() => setRegisterNEModalOpen(false)}
        onRegistered={(name, ref) => {
          addToast(
            'Non-Employee Registered',
            `${name}${ref ? ` (${ref})` : ''} added to Non-Employee directory.`,
            'success'
          );
          void fetchNonEmployees();
          void loadIncompleteSummary();
          void loadDuplicateCount();
        }}
      />

      <IncompleteCredentialsDrawer
        isOpen={isCredentialsDrawerOpen}
        onClose={() => setCredentialsDrawerOpen(false)}
        onCompleted={() => {
          loadIncompleteSummary();
          fetchEmployees();
          fetchNonEmployees();
        }}
      />

      {createdCredential &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-label="Temporary Account Credentials"
          >
            <div className="w-full max-w-sm bg-surface border border-line rounded-3xl shadow-2xl p-6 space-y-4 animate-scale-up">
              <div className="w-10 h-10 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
                <UserCheck className="w-5 h-5" />
              </div>

              <div className="text-center space-y-1">
                <h4 className="text-sm font-bold text-ink">Account Activated!</h4>
                <p className="text-xs text-zinc-500">
                  Copy the temporary password below and deliver it securely to <strong>{createdCredential.fullName}</strong> (<code>@{createdCredential.username}</code>).
                </p>
              </div>

              <div className="p-3 bg-canvas border border-line rounded-xl space-y-1 text-xs">
                <div className="text-zinc-400 text-[10px] uppercase font-bold">Temporary Password</div>
                <div className="flex items-center justify-between font-mono font-bold text-ink">
                  <span>{createdCredential.temporaryPassword}</span>
                  <button
                    type="button"
                    aria-label="Copy temporary password"
                    onClick={() => {
                      navigator.clipboard?.writeText(createdCredential.temporaryPassword);
                      setHasCopiedCreatedPwd(true);
                      setTimeout(() => setHasCopiedCreatedPwd(false), 2000);
                    }}
                    className="p-1 rounded hover:bg-zinc-200 text-zinc-600"
                    title="Copy password"
                  >
                    {hasCopiedCreatedPwd ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="text-[11px] text-amber-700 bg-amber-50 p-2 rounded-lg border border-amber-200">
                This credential is not stored in your browser and will not be displayed again.
              </div>

              <button
                type="button"
                onClick={() => {
                  setCreatedCredential(null);
                  setHasCopiedCreatedPwd(false);
                }}
                className="w-full py-2.5 rounded-xl bg-zinc-900 text-white hover:bg-zinc-800 text-xs font-semibold press-fx"
              >
                Done &amp; Dismiss
              </button>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
