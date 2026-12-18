import React from 'react';
import { CheckCircle2, Clock, ShieldAlert, Zap } from 'lucide-react';
import type { ReportKPIs } from '../../../api/client';
import { formatMinutesHMS } from '../../../utils/timeFormat';

export interface ExecutiveSummaryKpiCardsProps {
  kpis: ReportKPIs | null;
  onSelectReport: (reportId: number) => void;
}

export const ExecutiveSummaryKpiCards: React.FC<ExecutiveSummaryKpiCardsProps> = ({
  kpis,
  onSelectReport,
}) => {
  const handleKeyDown = (e: React.KeyboardEvent, reportId: number) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSelectReport(reportId);
    }
  };

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {/* Card 1: Monthly SLA Compliance (Hero Orange Accent Card) */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => onSelectReport(1)}
        onKeyDown={(e) => handleKeyDown(e, 1)}
        aria-label="View Monthly Ticket Summary"
        className="rounded-2xl bg-gradient-to-br from-orange-500 to-orange-600 text-white p-4 shadow-md transition-all cursor-pointer group flex flex-col justify-between focus:outline-none focus:ring-2 focus:ring-orange-500 animate-card-in stagger-1 card-hover-lift"
        title="Click to view Monthly Ticket Summary"
      >
        <div>
          <div className="flex items-center justify-between mb-3">
            <div className="w-8 h-8 rounded-xl bg-white/15 border border-white/25 text-white flex items-center justify-center">
              <CheckCircle2 className="w-4 h-4" />
            </div>
            <span className="px-2 py-0.5 rounded-full bg-black/20 text-orange-50 text-[10px] font-bold">
              Target: &gt;80%
            </span>
          </div>
          <p className="text-xs font-semibold text-orange-100 uppercase tracking-wider">
            On-Time Completion Rate
          </p>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-2xl font-extrabold tracking-tight text-white tabular-nums">
              {kpis?.sla_compliance_pct != null
                ? `${kpis.sla_compliance_pct.toFixed(1)}%`
                : '--'}
            </span>
            <span className="text-xs text-orange-100 font-semibold">
              {kpis?.total_tickets != null
                ? kpis.total_tickets > 0
                  ? `${kpis.completed ?? 0} / ${kpis.total_tickets} Done`
                  : '0 / 0 (No Tickets)'
                : '--'}
            </span>
          </div>
          <p className="text-[11px] text-orange-100/90 mt-1.5 line-clamp-2">
            Share of monthly tickets resolved within the 2-day target across all terminals.
          </p>
        </div>
        <div className="mt-3 pt-2.5 border-t border-white/15 flex items-center justify-between">
          <span className="text-[11px] font-semibold text-orange-100">
            Monthly Summary
          </span>
          <span className="text-[11px] font-bold text-white group-hover:translate-x-0.5 transition-transform">
            View Report &rarr;
          </span>
        </div>
      </div>

      {/* Card 2: Average Repair Time */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => onSelectReport(2)}
        onKeyDown={(e) => handleKeyDown(e, 2)}
        aria-label="View Technician Workload & Time"
        className="bg-surface border border-line rounded-2xl p-4 shadow-card hover:border-orange-500/50 transition-all cursor-pointer group flex flex-col justify-between focus:outline-none focus:ring-2 focus:ring-orange-500 animate-card-in stagger-2 card-hover-lift"
        title="Click to view Technician Workload & Time"
      >
        <div>
          <div className="flex items-center justify-between mb-3">
            <div className="w-8 h-8 rounded-xl bg-sky-500/10 border border-sky-500/20 text-sky-600 flex items-center justify-center">
              <Clock className="w-4 h-4" />
            </div>
            <span className="px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 text-[10px] font-bold border border-sky-200/60">
              Avg Repair Time
            </span>
          </div>
          <p className="text-xs font-semibold text-ink-subtle uppercase tracking-wider">
            Average Hands-On Repair Time
          </p>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-2xl font-bold tracking-tight text-ink tabular-nums">
              {kpis?.avg_labor_minutes != null
                ? formatMinutesHMS(kpis.avg_labor_minutes)
                : '--'}
            </span>
            <span className="text-xs text-ink-subtle font-medium">
              Hands-on repair
            </span>
          </div>
          <p className="text-[11px] text-ink-subtle mt-1.5 line-clamp-2">
            Average time spent actively fixing each issue, separate from travel or waiting time.
          </p>
        </div>
        <div className="mt-3 pt-2.5 border-t border-line/60 flex items-center justify-between">
          <span className="text-[11px] font-semibold text-ink-subtle">
            Technician Workload
          </span>
          <span className="text-[11px] font-bold text-orange-600 group-hover:translate-x-0.5 transition-transform">
            View Report &rarr;
          </span>
        </div>
      </div>

      {/* Card 3: Open Over 2 Days */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => onSelectReport(4)}
        onKeyDown={(e) => handleKeyDown(e, 4)}
        aria-label="View Open Over 2 Days Report"
        className="bg-surface border border-line rounded-2xl p-4 shadow-card hover:border-orange-500/50 hover:shadow-md transition-all cursor-pointer group flex flex-col justify-between focus:outline-none focus:ring-2 focus:ring-orange-500"
        title="Click to view Open Over 2 Days Report"
      >
        <div>
          <div className="flex items-center justify-between mb-3">
            <div className="w-8 h-8 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-600 flex items-center justify-center">
              <ShieldAlert className="w-4 h-4" />
            </div>
            <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 text-[10px] font-bold border border-rose-200/60">
              Over 48 Hours
            </span>
          </div>
          <p className="text-xs font-semibold text-ink-subtle uppercase tracking-wider">
            Open Over 2 Days
          </p>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-2xl font-bold tracking-tight text-ink tabular-nums">
              {kpis?.overdue_backlog != null
                ? `${kpis.overdue_backlog} Tickets`
                : '--'}
            </span>
            <span className="text-xs text-rose-600 font-semibold">
              {kpis?.overdue_backlog ? 'Needs follow-up' : 'Clear'}
            </span>
          </div>
          <p className="text-[11px] text-ink-subtle mt-1.5 line-clamp-2">
            Open tickets waiting longer than 2 days for parts, site visit, or follow-up.
          </p>
        </div>
        <div className="mt-3 pt-2.5 border-t border-line/60 flex items-center justify-between">
          <span className="text-[11px] font-semibold text-ink-subtle">
            Overdue Tickets
          </span>
          <span className="text-[11px] font-bold text-orange-600 group-hover:translate-x-0.5 transition-transform">
            View Report &rarr;
          </span>
        </div>
      </div>

      {/* Card 4: Same-Day Completion Rate */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => onSelectReport(7)}
        onKeyDown={(e) => handleKeyDown(e, 7)}
        aria-label="View Preventive Checkup Status"
        className="bg-surface border border-line rounded-2xl p-4 shadow-card hover:border-orange-500/50 hover:shadow-md transition-all cursor-pointer group flex flex-col justify-between focus:outline-none focus:ring-2 focus:ring-orange-500"
        title="Click to view Preventive Checkup Status"
      >
        <div>
          <div className="flex items-center justify-between mb-3">
            <div className="w-8 h-8 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-600 flex items-center justify-center">
              <Zap className="w-4 h-4" />
            </div>
            <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 text-[10px] font-bold border border-amber-200/60">
              Same-Day Close
            </span>
          </div>
          <p className="text-xs font-semibold text-ink-subtle uppercase tracking-wider">
            Same-Day Completion Rate
          </p>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-2xl font-bold tracking-tight text-ink tabular-nums">
              {kpis?.same_day_resolution_pct != null
                ? `${kpis.same_day_resolution_pct.toFixed(1)}%`
                : '--'}
            </span>
            <span className="text-xs text-amber-700 font-semibold">
              Finished same day
            </span>
          </div>
          <p className="text-[11px] text-ink-subtle mt-1.5 line-clamp-2">
            Share of tickets resolved on the same calendar day they were reported.
          </p>
        </div>
        <div className="mt-3 pt-2.5 border-t border-line/60 flex items-center justify-between">
          <span className="text-[11px] font-semibold text-zinc-500">
            Checkup Status
          </span>
          <span className="text-[11px] font-bold text-orange-600 group-hover:translate-x-0.5 transition-transform">
            View Report &rarr;
          </span>
        </div>
      </div>
    </div>
  );
};
