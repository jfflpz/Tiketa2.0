import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Fingerprint, ShieldCheck, RefreshCw } from 'lucide-react';
import { employeeRequestsApi } from '../../api/client';
import { useAppStore } from '../../store/useAppStore';
import type { EmployeeProfileRequest } from '../../types/team';
import { VerifiedEmployeeTable } from './components/VerifiedEmployeeTable';
import { AddEmployeeModal } from './components/AddEmployeeModal';

export const EmployeeDirectoryView: React.FC = () => {
  const verifiedEmployeesList = useAppStore((state) => state.verifiedEmployeesList);
  const fetchEmployees = useAppStore((state) => state.fetchEmployees);
  const fetchDictionaries = useAppStore((state) => state.fetchDictionaries);
  const createEmployeeProposalApi = useAppStore((state) => state.createEmployeeProposalApi);

  const [tab, setTab] = useState<'DIRECTORY' | 'PROPOSALS'>('DIRECTORY');
  const [isAddModalOpen, setAddModalOpen] = useState(false);
  const [proposals, setProposals] = useState<EmployeeProfileRequest[]>([]);
  const [loadingProposals, setLoadingProposals] = useState(false);

  const [employeeSearch, setEmployeeSearch] = useState('');
  const [companyFilter, setCompanyFilter] = useState('ALL');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [locationFilter, setLocationFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');
  const [missingEmailOnly, setMissingEmailOnly] = useState(false);

  const loadProposals = useCallback(async () => {
    setLoadingProposals(true);
    try {
      const rows = await employeeRequestsApi.list();
      setProposals(rows);
    } catch {
      setProposals([]);
    } finally {
      setLoadingProposals(false);
    }
  }, []);

  useEffect(() => {
    void fetchDictionaries();
    void fetchEmployees();
    void loadProposals();
  }, [fetchDictionaries, fetchEmployees, loadProposals]);

  const uniqueCompanies = useMemo(
    () => Array.from(new Set(verifiedEmployeesList.map((e) => e.company_name).filter(Boolean))).sort(),
    [verifiedEmployeesList]
  );
  const uniqueDepartments = useMemo(
    () => Array.from(new Set(verifiedEmployeesList.map((e) => e.department_name).filter(Boolean))).sort(),
    [verifiedEmployeesList]
  );
  const uniqueLocations = useMemo(
    () => Array.from(new Set(verifiedEmployeesList.map((e) => e.location_name).filter(Boolean))).sort(),
    [verifiedEmployeesList]
  );
  const missingEmailCount = useMemo(
    () => verifiedEmployeesList.filter((e) => !e.email).length,
    [verifiedEmployeesList]
  );

  const filteredEmployees = useMemo(() => {
    const q = employeeSearch.toLowerCase().trim();
    return verifiedEmployeesList.filter((e) => {
      if (companyFilter !== 'ALL' && e.company_name !== companyFilter) return false;
      if (deptFilter !== 'ALL' && e.department_name !== deptFilter) return false;
      if (locationFilter !== 'ALL' && e.location_name !== locationFilter) return false;
      if (statusFilter === 'ACTIVE' && e.is_active === false) return false;
      if (statusFilter === 'INACTIVE' && e.is_active !== false) return false;
      if (missingEmailOnly && Boolean(e.email)) return false;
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
  }, [
    verifiedEmployeesList,
    employeeSearch,
    companyFilter,
    deptFilter,
    locationFilter,
    statusFilter,
    missingEmailOnly,
  ]);

  const hasActiveFilters = Boolean(
    employeeSearch.trim() ||
      companyFilter !== 'ALL' ||
      deptFilter !== 'ALL' ||
      locationFilter !== 'ALL' ||
      statusFilter !== 'ALL' ||
      missingEmailOnly
  );

  const resetFilters = () => {
    setEmployeeSearch('');
    setCompanyFilter('ALL');
    setDeptFilter('ALL');
    setLocationFilter('ALL');
    setStatusFilter('ALL');
    setMissingEmailOnly(false);
  };

  return (
    <div className="space-y-4 pb-8 animate-fade-in">
      <div className="bg-surface border border-line rounded-2xl p-3 shadow-card flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 p-1 rounded-xl bg-canvas border border-line">
          <button
            type="button"
            onClick={() => setTab('DIRECTORY')}
            className={`py-1.5 px-3 rounded-lg text-xs font-bold transition-all press-fx flex items-center gap-1.5 ${
              tab === 'DIRECTORY'
                ? 'bg-orange-500 text-white shadow-xs'
                : 'text-ink-subtle hover:text-ink'
            }`}
          >
            <Fingerprint className="w-3.5 h-3.5" />
            <span>Verified Employee Profiles ({verifiedEmployeesList.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setTab('PROPOSALS')}
            className={`py-1.5 px-3 rounded-lg text-xs font-bold transition-all press-fx flex items-center gap-1.5 ${
              tab === 'PROPOSALS'
                ? 'bg-orange-500 text-white shadow-xs'
                : 'text-ink-subtle hover:text-ink'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>My Submitted Proposals ({proposals.length})</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            void fetchEmployees();
            void loadProposals();
          }}
          className="px-3 py-1.5 rounded-xl bg-canvas border border-line text-xs font-semibold text-ink-subtle hover:text-ink inline-flex items-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingProposals ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {tab === 'DIRECTORY' ? (
        <VerifiedEmployeeTable
          employees={filteredEmployees}
          canEdit={false}
          addButtonLabel="Propose Employee Profile"
          onOpenAddModal={() => setAddModalOpen(true)}
          onEditEmployee={() => {}}
          onDeleteEmployee={() => {}}
          employeeSearch={employeeSearch}
          onSearchChange={setEmployeeSearch}
          companyFilter={companyFilter}
          onCompanyFilterChange={setCompanyFilter}
          departmentFilter={deptFilter}
          onDepartmentFilterChange={setDeptFilter}
          locationFilter={locationFilter}
          onLocationFilterChange={setLocationFilter}
          statusFilter={statusFilter}
          onStatusFilterChange={setStatusFilter}
          missingEmailOnly={missingEmailOnly}
          onMissingEmailOnlyChange={setMissingEmailOnly}
          missingEmailCount={missingEmailCount}
          companiesList={uniqueCompanies}
          departmentsList={uniqueDepartments}
          locationsList={uniqueLocations}
          hasActiveFilters={hasActiveFilters}
          onResetFilters={resetFilters}
        />
      ) : (
        <div className="bg-surface border border-line rounded-3xl p-5 shadow-card space-y-4">
          <div>
            <h2 className="text-sm font-bold text-ink">
              Submitted Employee Profile Proposals ({proposals.length})
            </h2>
            <p className="text-xs text-ink-subtle">
              New profiles submitted by IT Support or Interns require Admin or Supervisor validation before going live.
            </p>
          </div>

          {proposals.length === 0 ? (
            <div className="py-10 text-center text-xs text-ink-subtle">
              You have not submitted any employee profile proposals yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {proposals.map((p) => (
                <div
                  key={p.id}
                  className="bg-canvas border border-line rounded-2xl p-4 space-y-2 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-bold text-ink">{p.full_name}</div>
                      <div className="font-mono text-[11px] text-ink-subtle">
                        {p.is_id_pending ? 'Pending HR ID (NE)' : `ID #${p.employee_id}`}{p.email ? ` • ${p.email}` : ''}
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                        p.status === 'approved'
                          ? 'bg-emerald-100 text-emerald-800'
                          : p.status === 'rejected'
                          ? 'bg-rose-100 text-rose-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {p.status}
                    </span>
                  </div>
                  <div className="text-[11px] text-ink-subtle">
                    {p.company_name} • {p.location_name} • {p.department_name}
                  </div>
                  {p.reviewer_name && (
                    <div className="text-[11px] text-ink-subtle">
                      Reviewed by: <span className="text-ink font-medium">{p.reviewer_name}</span>
                    </div>
                  )}
                  {p.rejection_reason && (
                    <div className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-[11px]">
                      Reason: {p.rejection_reason}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <AddEmployeeModal
        isOpen={isAddModalOpen}
        onClose={() => setAddModalOpen(false)}
        subtitle="Submitted profiles wait for Admin or Supervisor validation before activation."
        submitLabel="Submit for Validation"
        onSubmit={async (data) => {
          const created = await createEmployeeProposalApi(data);
          if (created) {
            await loadProposals();
            setTab('PROPOSALS');
            return true;
          }
          return false;
        }}
      />
    </div>
  );
};
