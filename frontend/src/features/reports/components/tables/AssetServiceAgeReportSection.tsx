import React, { useEffect, useState } from 'react';
import { AlertCircle, ChevronLeft, ChevronRight, HardDrive, Loader2 } from 'lucide-react';
import {
  reportsApi,
  extractApiErrorMessage,
  type AssetServiceAgeReportResponse,
  type AssetStatus,
} from '../../../../api/client';
import type { ReportFilterParams } from '../../export/types';
import { formatDurationHMS } from '../../../../utils/timeFormat';

export interface AssetServiceAgeReportSectionProps {
  filters: ReportFilterParams;
}

export const AssetServiceAgeReportSection: React.FC<AssetServiceAgeReportSectionProps> = ({
  filters,
}) => {
  const [allTime, setAllTime] = useState(false);
  const [statusFilter, setStatusFilter] = useState<AssetStatus | 'all'>('all');
  const [includeInactive, setIncludeInactive] = useState(false);
  const [includeUnserviced, setIncludeUnserviced] = useState(true);
  const [offset, setOffset] = useState(0);
  const limit = 25;

  const [report, setReport] = useState<AssetServiceAgeReportResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setOffset(0);
  }, [
    filters.date_from,
    filters.date_to,
    filters.company_id,
    filters.location_id,
    filters.department_id,
    allTime,
    statusFilter,
    includeInactive,
    includeUnserviced,
  ]);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setError(null);
    reportsApi
      .getAssetServiceAgeReport(
        {
          date_from: allTime ? undefined : filters.date_from,
          date_to: allTime ? undefined : filters.date_to,
          all_time: allTime,
          company_id: filters.company_id,
          location_id: filters.location_id,
          department_id: filters.department_id,
          status: statusFilter === 'all' ? undefined : statusFilter,
          include_inactive: includeInactive,
          include_unserviced: includeUnserviced,
          offset,
          limit,
        },
        controller.signal
      )
      .then((res) => setReport(res))
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(extractApiErrorMessage(err, 'Failed to load asset service-age report'));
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
    allTime,
    statusFilter,
    includeInactive,
    includeUnserviced,
    offset,
  ]);

  const total = report?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const currentPage = Math.floor(offset / limit) + 1;

  return (
    <div data-testid="asset-service-age-report" className="bg-white border border-[#ECEEF2] rounded-3xl p-5 shadow-card space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-ink flex items-center gap-2">
            <HardDrive className="w-4 h-4 text-teal-600" />
            <span>Asset Service-Age &amp; Cost Aggregation</span>
          </h3>
          {report && (
            <p className="text-[11px] text-ink-subtle font-mono">
              Window: {report.date_from} to {report.date_to} (as of {report.as_of})
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <select
            aria-label="Filter asset status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as AssetStatus | 'all')}
            className="px-2.5 py-1 rounded-xl bg-canvas border border-line text-xs"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="maintenance">Maintenance</option>
            <option value="retired">Retired</option>
          </select>

          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={includeUnserviced}
              onChange={(e) => setIncludeUnserviced(e.target.checked)}
              className="rounded border-line"
            />
            <span>Include Unserviced</span>
          </label>

          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={includeInactive}
              onChange={(e) => setIncludeInactive(e.target.checked)}
              className="rounded border-line"
            />
            <span>Include Inactive</span>
          </label>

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

      {report?.summary && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
          <div className="p-3 rounded-2xl bg-canvas border border-line">
            <div className="text-[10px] font-bold uppercase text-ink-subtle">Total Assets</div>
            <div className="text-base font-bold text-ink font-mono">{report.summary.total_assets}</div>
            <div className="text-[10px] text-ink-subtle">
              {report.summary.assets_with_known_age} known age
            </div>
          </div>
          <div className="p-3 rounded-2xl bg-canvas border border-line">
            <div className="text-[10px] font-bold uppercase text-ink-subtle">Linked Tickets</div>
            <div className="text-base font-bold text-ink font-mono">{report.summary.total_tickets}</div>
            <div className="text-[10px] text-ink-subtle">
              {report.summary.unlinked_tickets_in_window} unlinked in window
            </div>
          </div>
          <div className="p-3 rounded-2xl bg-canvas border border-line">
            <div className="text-[10px] font-bold uppercase text-ink-subtle">Total Repair Time</div>
            <div className="text-base font-bold text-ink font-mono">
              {formatDurationHMS(Number(report.summary.total_known_labor_hours ?? 0))}
            </div>
            <div className="text-[10px] text-ink-subtle">
              {report.summary.total_completed_tickets} completed
            </div>
          </div>
          <div className="p-3 rounded-2xl bg-canvas border border-line">
            <div className="text-[10px] font-bold uppercase text-ink-subtle">Known Service Cost</div>
            <div className="text-base font-bold text-emerald-700 font-mono">
              PHP {report.summary.total_known_service_cost ?? '0.00'}
            </div>
            <div className="text-[10px] text-ink-subtle">
              {report.summary.missing_service_cost_tickets} missing cost
            </div>
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="py-8 flex items-center justify-center gap-2 text-xs text-ink-subtle font-mono">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Loading asset service-age report...</span>
        </div>
      ) : error ? (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : !report || report.items.length === 0 ? (
        <p className="py-6 text-center text-xs text-ink-subtle">No assets matched the selected filters.</p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-canvas text-ink-subtle text-[11px] font-semibold border-y border-line">
                  <th className="py-2.5 px-3">Asset</th>
                  <th className="py-2.5 px-3">Location / Dept</th>
                  <th className="py-2.5 px-3 text-right">Service Age</th>
                  <th className="py-2.5 px-3 text-right">Tickets</th>
                  <th className="py-2.5 px-3 text-right">Repair Time</th>
                  <th className="py-2.5 px-3 text-right">Service Cost</th>
                  <th className="py-2.5 px-3">Data Gaps</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/60">
                {report.items.map((item) => (
                  <tr key={item.asset_id} className="hover:bg-zinc-50/60">
                    <td className="py-2.5 px-3">
                      <div className="font-mono font-bold text-ink">{item.asset_tag}</div>
                      <div className="text-[11px] text-ink-subtle">{item.name}</div>
                    </td>
                    <td className="py-2.5 px-3">
                      {item.location_name || item.location_id} • {item.department_name || item.department_id}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono">
                      {item.age_known && item.age_months != null ? `${item.age_months} mo` : 'Unknown'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono">
                      {item.ticket_count} ({item.completed_ticket_count} done)
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono">
                      {item.known_labor_hours != null ? formatDurationHMS(Number(item.known_labor_hours)) : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold text-emerald-700">
                      {item.known_service_cost != null ? `PHP ${item.known_service_cost}` : '—'}
                    </td>
                    <td className="py-2.5 px-3">
                      {item.data_gaps.length === 0 ? (
                        <span className="text-[10px] text-emerald-700 font-medium">Complete</span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {item.data_gaps.map((gap) => (
                            <span
                              key={gap}
                              className="text-[10px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 font-mono"
                            >
                              {gap}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between pt-1 text-xs text-ink-subtle">
              <span>
                Page {currentPage} of {totalPages} ({total} assets)
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={offset === 0}
                  onClick={() => setOffset(Math.max(0, offset - limit))}
                  className="px-2.5 py-1 rounded-lg border border-line bg-canvas disabled:opacity-40 inline-flex items-center gap-1"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Prev</span>
                </button>
                <button
                  type="button"
                  disabled={offset + limit >= total}
                  onClick={() => setOffset(offset + limit)}
                  className="px-2.5 py-1 rounded-lg border border-line bg-canvas disabled:opacity-40 inline-flex items-center gap-1"
                >
                  <span>Next</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
