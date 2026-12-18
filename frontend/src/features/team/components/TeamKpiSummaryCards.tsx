import React from 'react';
import { Users, UserCheck, Wrench, CheckCircle2, Fingerprint } from 'lucide-react';

export interface TeamKpiSummaryCardsProps {
  itStaffCount: number;
  activeTechCount: number;
  inProgressTicketsCount: number;
  closedTicketsCount: number;
  verifiedEmployeesCount: number;
}

export const TeamKpiSummaryCards: React.FC<TeamKpiSummaryCardsProps> = ({
  itStaffCount,
  activeTechCount,
  inProgressTicketsCount,
  closedTicketsCount,
  verifiedEmployeesCount,
}) => {
  return (
    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3.5">
      {/* Hero Orange Card */}
      <div className="rounded-2xl bg-gradient-to-br from-orange-500 to-orange-600 text-white p-4 shadow-md relative overflow-hidden flex flex-col justify-between animate-card-in stagger-1 card-hover-lift">
        <div className="w-20 h-20 rounded-full bg-white/10 absolute -right-5 -bottom-5 pointer-events-none" />
        <div className="flex items-center justify-between gap-2 relative z-10">
          <span className="text-[11px] font-bold uppercase tracking-wider text-orange-100">
            Total IT Specialists
          </span>
          <Users className="w-4 h-4 text-orange-100 shrink-0" />
        </div>
        <div className="flex flex-wrap items-baseline justify-between gap-2 mt-2 relative z-10">
          <span className="text-xl sm:text-2xl font-extrabold tabular-nums">{itStaffCount} Staff</span>
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-black/20 text-orange-50">
            Rostered
          </span>
        </div>
      </div>

      {/* Active / On-Duty */}
      <div className="rounded-2xl bg-surface border border-line p-4 shadow-card flex flex-col justify-between animate-card-in stagger-2 card-hover-lift">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-ink-subtle">
            Online &amp; On-Duty
          </span>
          <UserCheck className="w-4 h-4 text-emerald-500 shrink-0" />
        </div>
        <div className="flex flex-wrap items-baseline justify-between gap-2 mt-2">
          <span className="text-xl sm:text-2xl font-extrabold text-ink tabular-nums">{activeTechCount} Active</span>
          <span className="text-[11px] font-semibold text-ink-subtle">Live shift</span>
        </div>
      </div>

      {/* Active Bench Load */}
      <div className="rounded-2xl bg-surface border border-line p-4 shadow-card flex flex-col justify-between animate-card-in stagger-3 card-hover-lift">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-ink-subtle">
            Active Repair Load
          </span>
          <Wrench className="w-4 h-4 text-orange-500 shrink-0" />
        </div>
        <div className="flex flex-wrap items-baseline justify-between gap-2 mt-2">
          <span className="text-xl sm:text-2xl font-extrabold text-ink tabular-nums">
            {inProgressTicketsCount}
          </span>
          <span className="text-[11px] font-semibold text-ink-subtle">In Progress</span>
        </div>
      </div>

      {/* Closed Resolutions */}
      <div className="rounded-2xl bg-surface border border-line p-4 shadow-card flex flex-col justify-between animate-card-in stagger-4 card-hover-lift">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-ink-subtle">
            Closed Resolutions
          </span>
          <CheckCircle2 className="w-4 h-4 text-sky-500 shrink-0" />
        </div>
        <div className="flex flex-wrap items-baseline justify-between gap-2 mt-2">
          <span className="text-xl sm:text-2xl font-extrabold text-ink tabular-nums">
            {closedTicketsCount} Closed
          </span>
          <span className="text-[11px] font-semibold text-ink-subtle">Verified</span>
        </div>
      </div>

      {/* Employee Directory */}
      <div className="rounded-2xl bg-surface border border-line p-4 shadow-card flex flex-col justify-between animate-card-in stagger-5 card-hover-lift col-span-2 md:col-span-1">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-ink-subtle">
            Employee Directory
          </span>
          <Fingerprint className="w-4 h-4 text-indigo-500 shrink-0" />
        </div>
        <div className="flex flex-wrap items-baseline justify-between gap-2 mt-2">
          <span className="text-xl sm:text-2xl font-extrabold text-ink tabular-nums">
            {verifiedEmployeesCount} Verified
          </span>
          <span className="text-[11px] font-semibold text-ink-subtle">Directory</span>
        </div>
      </div>
    </div>
  );
};
