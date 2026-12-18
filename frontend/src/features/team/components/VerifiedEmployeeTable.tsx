import React from 'react';
import { Building2, Plus, Trash2, Pencil, RotateCcw, Search, X } from 'lucide-react';
import type { EmployeeProfile } from '../../../types';

export interface VerifiedEmployeeTableProps {
  employees: EmployeeProfile[];
  onOpenAddModal: () => void;
  onEditEmployee: (employee: EmployeeProfile) => void;
  onDeleteEmployee: (empId: string, name: string) => void;
  employeeSearch?: string;
  onSearchChange?: (val: string) => void;
  companyFilter?: string;
  onCompanyFilterChange?: (val: string) => void;
  departmentFilter?: string;
  onDepartmentFilterChange?: (val: string) => void;
  locationFilter?: string;
  onLocationFilterChange?: (val: string) => void;
  statusFilter?: 'ALL' | 'ACTIVE' | 'INACTIVE';
  onStatusFilterChange?: (val: 'ALL' | 'ACTIVE' | 'INACTIVE') => void;
  missingEmailOnly?: boolean;
  onMissingEmailOnlyChange?: (val: boolean) => void;
  missingEmailCount?: number;
  companiesList?: string[];
  departmentsList?: string[];
  locationsList?: string[];
  hasActiveFilters?: boolean;
  onResetFilters?: () => void;
  canEdit?: boolean;
  addButtonLabel?: string;
}

export const VerifiedEmployeeTable: React.FC<VerifiedEmployeeTableProps> = ({
  employees,
  onOpenAddModal,
  onEditEmployee,
  onDeleteEmployee,
  employeeSearch = '',
  onSearchChange,
  companyFilter = 'ALL',
  onCompanyFilterChange,
  departmentFilter = 'ALL',
  onDepartmentFilterChange,
  locationFilter = 'ALL',
  onLocationFilterChange,
  statusFilter = 'ALL',
  onStatusFilterChange,
  missingEmailOnly = false,
  onMissingEmailOnlyChange,
  missingEmailCount = 0,
  companiesList = [],
  departmentsList = [],
  locationsList = [],
  hasActiveFilters = false,
  onResetFilters,
  canEdit = true,
  addButtonLabel = 'Add Employee',
}) => {
  return (
    <div className="bg-white border border-[#ECEEF2] rounded-3xl p-5 shadow-card space-y-4">
      {/* Header with Title and One-Liner Filter Controls */}
      <div className="space-y-3 pb-3 border-b border-[#ECEEF2]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-ink">
              Verified Company Employee Directory ({employees.length})
            </h2>
            <p className="text-xs text-zinc-500">
              Authorized staff profiles for automated kiosk binding
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenAddModal}
            className="py-1.5 px-3 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm transition-colors press-fx whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            <span>{addButtonLabel}</span>
          </button>
        </div>

        {/* One-Liner Filters Row */}
        <div className="flex flex-wrap lg:flex-nowrap items-center gap-2">
          {onSearchChange && (
            <div className="relative flex-1 min-w-[160px]">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                aria-label="Search employees by name or ID"
                value={employeeSearch}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Search name or ID..."
                className="w-full pl-8 pr-7 py-1.5 bg-[#F8F9FA] border border-[#ECEEF2] rounded-xl text-xs text-ink placeholder:text-zinc-400 focus:outline-none focus:border-orange-400"
              />
              {employeeSearch && (
                <button
                  type="button"
                  aria-label="Clear employee search"
                  onClick={() => onSearchChange('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-ink"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          )}
          {onCompanyFilterChange && (
            <select
              value={companyFilter}
              onChange={(e) => onCompanyFilterChange(e.target.value)}
              className="px-2.5 py-1.5 bg-[#F8F9FA] border border-[#ECEEF2] rounded-xl text-xs font-semibold text-ink focus:outline-none focus:border-orange-400 max-w-[155px]"
              aria-label="Filter by Company"
            >
              <option value="ALL">All Companies</option>
              {companiesList.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          )}

          {onDepartmentFilterChange && (
            <select
              value={departmentFilter}
              onChange={(e) => onDepartmentFilterChange(e.target.value)}
              className="px-2.5 py-1.5 bg-[#F8F9FA] border border-[#ECEEF2] rounded-xl text-xs font-semibold text-ink focus:outline-none focus:border-orange-400 max-w-[155px]"
              aria-label="Filter by Department"
            >
              <option value="ALL">All Departments</option>
              {departmentsList.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          )}

          {onLocationFilterChange && (
            <select
              value={locationFilter}
              onChange={(e) => onLocationFilterChange(e.target.value)}
              className="px-2.5 py-1.5 bg-[#F8F9FA] border border-[#ECEEF2] rounded-xl text-xs font-semibold text-ink focus:outline-none focus:border-orange-400 max-w-[145px]"
              aria-label="Filter by Location"
            >
              <option value="ALL">All Locations</option>
              {locationsList.map((l) => (
                <option key={l} value={l}>{l}</option>
              ))}
            </select>
          )}

          {onStatusFilterChange && (
            <select
              value={statusFilter}
              onChange={(e) => onStatusFilterChange(e.target.value as any)}
              className="px-2.5 py-1.5 bg-[#F8F9FA] border border-[#ECEEF2] rounded-xl text-xs font-semibold text-ink focus:outline-none focus:border-orange-400"
              aria-label="Filter by Status"
            >
              <option value="ALL">All Status</option>
              <option value="ACTIVE">Active Only</option>
              <option value="INACTIVE">Inactive Only</option>
            </select>
          )}

          {onMissingEmailOnlyChange && (
            <button
              type="button"
              onClick={() => onMissingEmailOnlyChange(!missingEmailOnly)}
              className={`py-1.5 px-2.5 rounded-xl text-xs font-bold border transition-colors press-fx whitespace-nowrap shrink-0 ${
                missingEmailOnly
                  ? 'bg-amber-500 text-white border-amber-500 shadow-xs'
                  : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
              }`}
              aria-pressed={missingEmailOnly}
            >
              Missing Email Only ({missingEmailCount})
            </button>
          )}

          {hasActiveFilters && onResetFilters && (
            <button
              type="button"
              onClick={onResetFilters}
              className="py-1.5 px-2.5 rounded-xl bg-zinc-100 hover:bg-zinc-200 text-zinc-600 text-xs font-semibold inline-flex items-center gap-1 transition-colors press-fx whitespace-nowrap shrink-0"
              title="Reset all filters"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>
          )}
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-[#F8F9FA] text-zinc-500 text-[11px] font-semibold border-y border-[#ECEEF2]">
              <th className="py-2.5 px-3">Employee ID</th>
              <th className="py-2.5 px-3">Full Name</th>
              <th className="py-2.5 px-3">Email</th>
              <th className="py-2.5 px-3">Company</th>
              <th className="py-2.5 px-3">Assigned Location</th>
              <th className="py-2.5 px-3">Department</th>
              <th className="py-2.5 px-3">Status</th>
              {canEdit && <th className="py-2.5 px-3 text-right">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#ECEEF2]">
            {employees.length === 0 ? (
              <tr>
                <td colSpan={canEdit ? 8 : 7} className="py-8 text-center text-zinc-400 space-y-1">
                  <p className="text-xs font-semibold">No employee profiles match the selected filters.</p>
                  {hasActiveFilters && onResetFilters && (
                    <button
                      type="button"
                      onClick={onResetFilters}
                      className="text-xs text-orange-600 font-bold hover:underline"
                    >
                      Clear filters to show all profiles
                    </button>
                  )}
                </td>
              </tr>
            ) : (
              employees.map((emp) => {
                const isDeactivated = emp.is_active === false;

                return (
                  <tr
                    key={emp.id || emp.employee_id}
                    onClick={canEdit ? () => onEditEmployee(emp) : undefined}
                    className={`transition-colors ${canEdit ? 'hover:bg-orange-50/60 cursor-pointer' : 'hover:bg-zinc-50/50'} ${
                      isDeactivated ? 'opacity-60 bg-zinc-50/40' : ''
                    }`}
                    title={canEdit ? 'Click row to view details and edit employee' : undefined}
                  >
                    <td className="py-3 px-3">
                      <span className="font-mono font-bold text-xs px-2 py-0.5 rounded-lg bg-zinc-900 text-white">
                        {emp.employee_id}
                      </span>
                    </td>
                    <td className="py-3 px-3 font-bold text-ink">{emp.full_name}</td>
                    <td className="py-3 px-3">
                      {emp.email ? (
                        <span className="font-mono text-zinc-500">{emp.email}</span>
                      ) : (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border
                        border-amber-200">
                          Missing email
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-zinc-700">{emp.company_name}</td>
                    <td className="py-3 px-3">
                      <span className="inline-flex items-center gap-1 text-zinc-600 font-medium">
                        <Building2 className="w-3 h-3 text-orange-500" />
                        {emp.location_name}
                      </span>
                    </td>
                    <td className="py-3 px-3 font-medium text-zinc-700">{emp.department_name}</td>
                    <td className="py-3 px-3">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          isDeactivated
                            ? 'bg-zinc-100 text-zinc-500 border border-zinc-200'
                            : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        }`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${isDeactivated ? 'bg-zinc-400' : 'bg-emerald-500'}`} />
                        {isDeactivated ? 'Inactive' : 'Active'}
                      </span>
                    </td>
                    {canEdit && (
                      <td className="py-3 px-3 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onEditEmployee(emp);
                            }}
                            className="p-1 rounded-lg text-zinc-400 hover:text-orange-600 hover:bg-orange-50 transition-colors"
                            title="Edit Employee"
                            aria-label="Edit Employee"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteEmployee(emp.employee_id, emp.full_name);
                            }}
                            className="p-1 rounded-lg text-zinc-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                            title="Delete Employee"
                            aria-label="Delete Employee"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
