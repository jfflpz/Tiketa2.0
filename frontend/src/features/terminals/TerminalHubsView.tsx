import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Building2,
  Search,
  Check,
  RefreshCw,
  AlertCircle,
  Settings2,
  X,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { TerminalHubDetailModal } from './TerminalHubDetailModal';
import { TerminalAdminConfigModal } from './components/TerminalAdminConfigModal';
import { locationApi, type HubSummaryOut } from '../../api/client';

type HubLoadFilter = 'all' | 'active' | 'clear';

export const TerminalHubsView: React.FC = () => {
  const currentUser = useAppStore((state) => state.currentUser);
  const fetchQueueApi = useAppStore((state) => state.fetchQueueApi);
  const hubSummariesVersion = useAppStore((state) => state.hubSummariesVersion);

  const [hubs, setHubs] = useState<HubSummaryOut[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [isStale, setIsStale] = useState<boolean>(false);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [hubSearch, setHubSearch] = useState('');
  const [loadFilter, setLoadFilter] = useState<HubLoadFilter>('all');
  const [selectedHubCode, setSelectedHubCode] = useState<string | null>(null);
  const [isAdminConfigOpen, setIsAdminConfigOpen] = useState(false);

  const selectedHub = hubs.find((h) => h.code === selectedHubCode) ?? null;

  const seqRef = React.useRef<number>(0);

  useEffect(() => {
    return () => {
      seqRef.current++;
    };
  }, []);

  const fetchHubs = useCallback(async (isManualRefresh = false) => {
    const currentSeq = ++seqRef.current;
    if (isManualRefresh) {
      setIsRefreshing(true);
    } else {
      setIsLoading(true);
    }
    setError(null);

    try {
      const [summariesRes, queueRes] = await Promise.allSettled([
        locationApi.getHubSummaries(),
        fetchQueueApi(),
      ]);

      if (currentSeq !== seqRef.current) return;

      if (summariesRes.status === 'fulfilled') {
        setHubs(summariesRes.value);
        setIsStale(false);
        setLastUpdated(new Date());

        if (queueRes.status === 'rejected' || (queueRes.status === 'fulfilled' && queueRes.value === false)) {
          const qErr =
            queueRes.status === 'rejected' && queueRes.reason instanceof Error
              ? queueRes.reason.message
              : 'Failed to update queue preview';
          setError(`Hub summaries refreshed, but ticket queue preview failed: ${qErr}`);
          setIsStale(true);
        } else {
          setError(null);
        }
      } else {
        const msg =
          summariesRes.reason instanceof Error
            ? summariesRes.reason.message
            : 'Failed to load terminal hub summaries';
        setError(msg);
        setHubs((prev) => {
          if (prev.length > 0) {
            setIsStale(true);
          }
          return prev;
        });
      }
    } catch (err: unknown) {
      if (currentSeq !== seqRef.current) return;
      const msg = err instanceof Error ? err.message : 'Failed to load terminal hub summaries';
      setError(msg);
      setHubs((prev) => {
        if (prev.length > 0) {
          setIsStale(true);
        }
        return prev;
      });
    } finally {
      if (currentSeq === seqRef.current) {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    }
  }, [fetchQueueApi]);

  useEffect(() => {
    fetchHubs();
  }, [fetchHubs, hubSummariesVersion]);

  const counts = useMemo(() => {
    let activeHubs = 0;
    for (const h of hubs) {
      if (h.total_active_count > 0) activeHubs++;
    }
    return {
      activeHubs,
      clearHubs: Math.max(0, hubs.length - activeHubs),
    };
  }, [hubs]);

  const filteredHubs = hubs.filter((h) => {
    if (loadFilter === 'active' && h.total_active_count <= 0) return false;
    if (loadFilter === 'clear' && h.total_active_count > 0) return false;
    if (!hubSearch.trim()) return true;
    const q = hubSearch.toLowerCase();
    return (
      h.name.toLowerCase().includes(q) ||
      h.code.toLowerCase().includes(q) ||
      Boolean(h.top_issue_task_name && h.top_issue_task_name.toLowerCase().includes(q)) ||
      h.departments.some((d) => d.name.toLowerCase().includes(q) || d.code.toLowerCase().includes(q))
    );
  });

  return (
    <div className="space-y-5 pb-8 animate-fade-in">
      {/* Compact Control & Triage Bar */}
      <div className="bg-surface border border-line rounded-2xl p-3.5 shadow-card flex flex-col lg:flex-row lg:items-center justify-between gap-3 animate-card-in stagger-1">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2">
            <span className="w-1 h-4 rounded-full bg-orange-500" />
            <h1 className="text-sm font-bold text-ink tracking-tight">
              {hubs.length > 0 ? `${hubs.length} Locations Monitor` : 'Locations Monitor'}
            </h1>
            {isStale && (
              <span className="px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 text-[10px] font-bold">
                Cached Data
              </span>
            )}
          </div>

          {hubs.length > 0 && (
            <div
              role="group"
              aria-label="Filter locations by load"
              className="inline-flex items-center gap-1 p-1 rounded-xl bg-canvas border border-line"
            >
              <button
                type="button"
                onClick={() => setLoadFilter('all')}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all duration-150 press-fx tabular-nums ${
                  loadFilter === 'all'
                    ? 'bg-orange-500 text-white shadow-xs'
                    : 'text-ink-subtle hover:text-ink'
                }`}
              >
                All ({hubs.length})
              </button>
              <button
                type="button"
                onClick={() => setLoadFilter('active')}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all duration-150 press-fx tabular-nums ${
                  loadFilter === 'active'
                    ? 'bg-orange-500 text-white shadow-xs'
                    : 'text-ink-subtle hover:text-ink'
                }`}
              >
                Busy ({counts.activeHubs})
              </button>
              <button
                type="button"
                onClick={() => setLoadFilter('clear')}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all duration-150 press-fx tabular-nums ${
                  loadFilter === 'clear'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-ink-subtle hover:text-ink'
                }`}
              >
                Clear ({counts.clearHubs})
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {lastUpdated && (
            <span className="text-[11px] font-mono text-ink-subtle hidden xl:inline tabular-nums">
              Updated {lastUpdated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </span>
          )}

          <div className="relative flex-1 sm:w-56 min-w-[180px]">
            <Search className="w-3.5 h-3.5 text-ink-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              aria-label="Search terminal locations"
              value={hubSearch}
              onChange={(e) => setHubSearch(e.target.value)}
              placeholder="Search terminal hubs..."
              className="w-full pl-8 pr-7 py-1.5 bg-canvas border border-line rounded-xl text-xs text-ink placeholder:text-ink-faint focus:outline-none focus:border-orange-500 transition-colors"
            />
            {hubSearch && (
              <button
                type="button"
                aria-label="Clear location search"
                onClick={() => setHubSearch('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded text-ink-subtle hover:text-ink"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => fetchHubs(true)}
            disabled={isRefreshing || isLoading}
            className="py-1.5 px-3 rounded-xl bg-canvas hover:bg-orange-50 dark:hover:bg-orange-500/15 text-ink hover:text-orange-600 border border-line text-xs font-semibold inline-flex items-center gap-1.5 transition-colors press-fx"
            title="Refresh terminal summaries"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-orange-500' : ''}`} />
            <span>Refresh</span>
          </button>

          {(currentUser?.role === 'admin' || currentUser?.role === 'supervisor') && (
            <button
              type="button"
              onClick={() => setIsAdminConfigOpen(true)}
              className="py-1.5 px-3.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm transition-colors press-fx"
              title="Configure Locations & Departments"
            >
              <Settings2 className="w-3.5 h-3.5" />
              <span>Station Administration</span>
            </button>
          )}
        </div>
      </div>

      {/* Stale Warning Banner */}
      {isStale && error && (
        <div className="p-3 bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 rounded-2xl flex items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-300">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              <strong>Refresh Failed:</strong> Showing previously cached terminal data ({error}).
            </span>
          </div>
          <button
            type="button"
            onClick={() => fetchHubs(true)}
            className="text-[11px] font-bold text-amber-800 dark:text-amber-200 underline"
          >
            Retry Now
          </button>
        </div>
      )}

      {/* Loading / Error / Empty / Cards Grid */}
      {isLoading ? (
        <div className="p-16 bg-surface border border-line rounded-2xl text-center space-y-3 shadow-card">
          <RefreshCw className="w-8 h-8 animate-spin mx-auto text-orange-500" />
          <h3 className="text-sm font-bold text-ink">Loading Location Summaries</h3>
          <p className="text-xs text-ink-subtle">
            Querying authoritative ticket metrics and department mappings...
          </p>
        </div>
      ) : error && hubs.length === 0 ? (
        <div className="p-12 bg-surface border border-rose-200 dark:border-rose-500/30 rounded-2xl text-center space-y-3 shadow-card">
          <AlertCircle className="w-10 h-10 text-rose-500 mx-auto" />
          <h3 className="text-sm font-bold text-ink">Failed to Load Locations</h3>
          <p className="text-xs text-ink-subtle max-w-md mx-auto">{error}</p>
          <button
            type="button"
            onClick={() => fetchHubs(false)}
            className="px-4 py-2 bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold rounded-xl transition-colors press-fx"
          >
            Retry Loading
          </button>
        </div>
      ) : filteredHubs.length === 0 ? (
        <div className="p-12 bg-surface border border-line rounded-2xl text-center space-y-2 shadow-card">
          <Building2 className="w-10 h-10 text-ink-faint mx-auto" />
          <h3 className="text-sm font-bold text-ink">No Locations Found</h3>
          <p className="text-xs text-ink-subtle">
            {hubSearch ? `No terminal hub stations match "${hubSearch}".` : 'No hubs match the selected filter.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filteredHubs.map((hub, idx) => {
            const hasActive = hub.total_active_count > 0;
            const staggerClass = `stagger-${Math.min(6, (idx % 6) + 1)}`;

            return (
              <div
                key={hub.id || hub.code}
                role="button"
                tabIndex={0}
                onClick={() => setSelectedHubCode(hub.code)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedHubCode(hub.code);
                  }
                }}
                aria-label={`View ${hub.name} terminal station details: ${hub.total_active_count} active tickets`}
                className={`bg-surface border border-line rounded-2xl p-5 shadow-card flex flex-col justify-between gap-6 hover:border-line-dark hover:shadow-lg transition-all cursor-pointer group focus:outline-none focus:ring-2 focus:ring-orange-400 card-hover-lift animate-card-in ${staggerClass}`}
              >
                {/* Top Row: Circular Hub Emblem + Right Status Badge */}
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <div
                      className={`w-11 h-11 rounded-full border flex items-center justify-center font-mono text-xs font-extrabold shrink-0 transition-transform group-hover:scale-105 ${
                        hasActive
                          ? 'bg-orange-50 text-orange-600 border-orange-200 dark:bg-orange-500/15 dark:text-orange-300 dark:border-orange-500/30'
                          : 'bg-canvas text-ink border-line'
                      }`}
                    >
                      {hub.code}
                    </div>

                    {hasActive ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-500/30 text-[11px] font-semibold shrink-0 tabular-nums">
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                        {hub.total_active_count} Active
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-canvas text-ink-subtle border border-line text-[11px] font-semibold shrink-0">
                        <Check className="w-3 h-3 text-emerald-500" />
                        Queue Clear
                      </span>
                    )}
                  </div>

                  {/* Identity & Compact Tag Pills */}
                  <div className="space-y-2.5">
                    <div>
                      <p className="text-xs font-medium text-ink-subtle">
                        {hub.departments.length} Operating Dept{hub.departments.length !== 1 ? 's' : ''}
                      </p>
                      <h3 className="text-[17px] font-bold text-ink tracking-tight leading-snug mt-0.5 group-hover:text-orange-600 transition-colors truncate">
                        {hub.name}
                      </h3>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <span className="px-2.5 py-1 rounded-md bg-canvas border border-line/70 text-[11px] font-semibold text-ink-muted tabular-nums">
                        Open {hub.open_count}
                      </span>
                      <span className="px-2.5 py-1 rounded-md bg-canvas border border-line/70 text-[11px] font-semibold text-ink-muted tabular-nums">
                        In Prog {hub.in_progress_count}
                      </span>
                      <span className="px-2.5 py-1 rounded-md bg-canvas border border-line/70 text-[11px] font-semibold text-ink-muted tabular-nums">
                        Awaiting {hub.resolved_count}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Bottom Divider + Clean Metric + Solid Pill CTA */}
                <div className="pt-4 border-t border-line flex items-end justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-extrabold text-ink tabular-nums">
                      {hub.closed_this_month_count} tickets
                    </div>
                    <p
                      className="text-[11px] text-ink-subtle truncate mt-0.5"
                      title={hub.top_issue_task_name ?? 'No recent issues'}
                    >
                      {hub.top_issue_task_name
                        ? `${hub.top_issue_task_name} (${hub.top_issue_count})`
                        : 'No recent issues'}
                    </p>
                  </div>

                  <span className="px-3.5 py-2 rounded-xl bg-zinc-900 group-hover:bg-orange-500 dark:bg-orange-500 dark:group-hover:bg-orange-600 text-white text-xs font-bold transition-colors press-fx shrink-0">
                    Inspect Hub
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Terminal Admin Configuration Modal */}
      <TerminalAdminConfigModal
        isOpen={isAdminConfigOpen}
        onClose={() => setIsAdminConfigOpen(false)}
        onRefreshHubs={() => fetchHubs(true)}
      />

      {/* Terminal Hub Details Modal */}
      {selectedHub && (
        <TerminalHubDetailModal
          hub={selectedHub}
          onClose={() => setSelectedHubCode(null)}
          onRefreshHubs={() => fetchHubs(true)}
        />
      )}
    </div>
  );
};
