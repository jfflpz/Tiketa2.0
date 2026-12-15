import React, { useEffect, useState } from 'react';
import { AlertCircle, ChevronDown, ChevronRight, Loader2, ShieldAlert } from 'lucide-react';
import {
  reportsApi,
  extractApiErrorMessage,
  type ClassificationRiskReportResponse,
  type RiskLevel,
} from '../../../../api/client';
import type { ReportFilterParams } from '../../export/types';

export interface ClassificationRiskReportSectionProps {
  filters: ReportFilterParams;
}

export const ClassificationRiskReportSection: React.FC<
  ClassificationRiskReportSectionProps
> = ({ filters }) => {
  const [riskFilter, setRiskFilter] = useState<RiskLevel | 'unknown' | 'all'>('all');
  const [allTime, setAllTime] = useState(false);
  const [expandedCode, setExpandedCode] = useState<string | null>(null);

  const [report, setReport] = useState<ClassificationRiskReportResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setError(null);
    reportsApi
      .getClassificationRiskReport(
        {
          date_from: allTime ? undefined : filters.date_from,
          date_to: allTime ? undefined : filters.date_to,
          all_time: allTime,
          company_id: filters.company_id,
          location_id: filters.location_id,
          department_id: filters.department_id,
          risk: riskFilter === 'all' ? undefined : riskFilter,
        },
        controller.signal
      )
      .then((res) => setReport(res))
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(extractApiErrorMessage(err, 'Failed to load classification & risk report'));
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });
    return () => controller.abort();
  }, [
    filters.date_from,
    filters.date_to,
    filters.company_id,
    filters.location_id,
    filters.department_id,
    riskFilter,
    allTime,
  ]);

  return (
    <div
      data-testid="classification-risk-report"
      className="bg-white border border-[#ECEEF2] rounded-3xl p-5 shadow-card space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-ink flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-600" />
            <span>Ticket Classification &amp; Risk Breakdown</span>
          </h3>
          {report && (
            <p className="text-[11px] text-ink-subtle font-mono">
              Window: {report.date_from} to {report.date_to} • Total: {report.total_tickets} • Overridden:{' '}
              {report.overridden_tickets}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <select
            aria-label="Filter by risk level"
            value={riskFilter}
            onChange={(e) => setRiskFilter(e.target.value as RiskLevel | 'unknown' | 'all')}
            className="px-2.5 py-1 rounded-xl bg-canvas border border-line text-xs"
          >
            <option value="all">All Risk Levels</option>
            <option value="Low">Low</option>
            <option value="Medium">Medium</option>
            <option value="High">High</option>
            <option value="Critical">Critical</option>
            <option value="unknown">Unknown / Missing</option>
          </select>

          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={allTime}
              onChange={(e) => setAllTime(e.target.checked)}
              className="rounded border-line"
            />
            <span>All Time</span>
          </label>
        </div>
      </div>

      {report && (
        <div className="flex flex-wrap gap-2 text-[11px] font-mono">
          {Object.entries(report.risk_totals).map(([level, count]) => (
            <span
              key={level}
              className="px-2.5 py-1 rounded-xl bg-canvas border border-line text-ink"
            >
              {level}: <strong>{count}</strong>
            </span>
          ))}
        </div>
      )}

      {isLoading ? (
        <div className="py-8 flex items-center justify-center gap-2 text-xs text-ink-subtle font-mono">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Loading classification &amp; risk report...</span>
        </div>
      ) : error ? (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : !report || report.categories.length === 0 ? (
        <p className="py-6 text-center text-xs text-ink-subtle">
          No classification data matched the selected filters.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-canvas text-ink-subtle text-[11px] font-semibold border-y border-line">
                <th className="py-2.5 px-3 w-8" />
                <th className="py-2.5 px-3">Category</th>
                <th className="py-2.5 px-3 text-right">Total</th>
                <th className="py-2.5 px-3 text-right">Direct</th>
                <th className="py-2.5 px-3 text-right">Subcategories</th>
                <th className="py-2.5 px-3">Risk Breakdown</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line/60">
              {report.categories.map((cat) => {
                const isExpanded = expandedCode === cat.code;
                return (
                  <React.Fragment key={cat.code}>
                    <tr className="hover:bg-zinc-50/60">
                      <td className="py-2.5 px-3">
                        {cat.subcategories.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setExpandedCode(isExpanded ? null : cat.code)}
                            aria-label={`Toggle subcategories for ${cat.code}`}
                            className="p-1 rounded hover:bg-canvas text-ink-subtle"
                          >
                            {isExpanded ? (
                              <ChevronDown className="w-4 h-4" />
                            ) : (
                              <ChevronRight className="w-4 h-4" />
                            )}
                          </button>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="font-mono font-bold text-ink">{cat.code}</span>{' '}
                        <span className="text-ink-subtle">— {cat.name}</span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold">
                        {cat.total_tickets}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono">
                        {cat.direct_parent_tickets}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono">
                        {cat.subcategory_tickets}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px]">
                        {Object.entries(cat.risk_breakdown)
                          .map(([k, v]) => `${k}:${v}`)
                          .join(' • ')}
                      </td>
                    </tr>
                    {isExpanded &&
                      cat.subcategories.map((sub) => (
                        <tr key={sub.code} className="bg-canvas/60">
                          <td />
                          <td className="py-2 px-3 pl-7">
                            <span className="font-mono font-semibold text-ink">{sub.code}</span>{' '}
                            <span className="text-ink-subtle">— {sub.name}</span>
                          </td>
                          <td className="py-2 px-3 text-right font-mono">{sub.total_tickets}</td>
                          <td className="py-2 px-3 text-right font-mono text-ink-subtle">—</td>
                          <td className="py-2 px-3 text-right font-mono text-ink-subtle">—</td>
                          <td className="py-2 px-3 font-mono text-[11px]">
                            {Object.entries(sub.risk_breakdown)
                              .map(([k, v]) => `${k}:${v}`)
                              .join(' • ')}
                          </td>
                        </tr>
                      ))}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
