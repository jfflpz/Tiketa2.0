import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  Users,
  Ticket as TicketIcon,
  Loader2,
  AlertCircle,
  X,
} from 'lucide-react';
import {
  reportsApi,
  extractApiErrorMessage,
  type ChronicLocationDepartmentGroup,
  type ChronicRequesterDrilldownResponse,
  type ChronicRequesterPersonOut,
  type ChronicRequesterTicketPage,
} from '../../../../api/client';
import type { ReportFilterParams } from '../../export/types';

export interface ChronicRequestorDrilldownSectionProps {
  filters: ReportFilterParams;
}

const IDENTITY_BADGE: Record<
  ChronicRequesterPersonOut['identity_kind'],
  { label: string; className: string }
> = {
  employee: {
    label: 'Employee',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  nonemployee: {
    label: 'Non-Employee',
    className: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  legacy_unverified: {
    label: 'Legacy Unverified',
    className: 'bg-zinc-100 text-zinc-600 border-zinc-200',
  },
};

export const ChronicRequestorDrilldownSection: React.FC<
  ChronicRequestorDrilldownSectionProps
> = ({ filters }) => {
  const [minTickets, setMinTickets] = useState(3);
  const [includeLegacy, setIncludeLegacy] = useState(true);
  const [allTime, setAllTime] = useState(false);
  const [offset, setOffset] = useState(0);
  const limit = 20;

  const [drilldown, setDrilldown] = useState<ChronicRequesterDrilldownResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [selectedPerson, setSelectedPerson] = useState<ChronicRequesterPersonOut | null>(null);
  const [selectedGroup, setSelectedGroup] = useState<ChronicLocationDepartmentGroup | null>(null);
  const [ticketOffset, setTicketOffset] = useState(0);
  const ticketLimit = 10;

  const [ticketPage, setTicketPage] = useState<ChronicRequesterTicketPage | null>(null);
  const [isLoadingTickets, setIsLoadingTickets] = useState(false);
  const [ticketsError, setTicketsError] = useState<string | null>(null);

  // Reset pagination when base filters change
  useEffect(() => {
    setOffset(0);
    setSelectedPerson(null);
    setSelectedGroup(null);
    setTicketPage(null);
  }, [
    filters.date_from,
    filters.date_to,
    filters.company_id,
    filters.location_id,
    filters.department_id,
    minTickets,
    includeLegacy,
    allTime,
  ]);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setError(null);
    reportsApi
      .getChronicRequestersDrilldown(
        {
          date_from: allTime ? undefined : filters.date_from,
          date_to: allTime ? undefined : filters.date_to,
          all_time: allTime,
          company_id: filters.company_id,
          location_id: filters.location_id,
          department_id: filters.department_id,
          min_tickets: minTickets,
          include_legacy: includeLegacy,
          offset,
          limit,
        },
        controller.signal
      )
      .then((res) => {
        setDrilldown(res);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(extractApiErrorMessage(err, 'Failed to load repeat-requester drilldown'));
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
    minTickets,
    includeLegacy,
    allTime,
    offset,
  ]);

  useEffect(() => {
    if (!selectedPerson) return;
    const controller = new AbortController();
    setIsLoadingTickets(true);
    setTicketsError(null);
    reportsApi
      .getChronicRequesterTickets(
        {
          identity_key: selectedPerson.identity_key,
          date_from: allTime ? undefined : filters.date_from,
          date_to: allTime ? undefined : filters.date_to,
          all_time: allTime,
          company_id: filters.company_id,
          location_id: filters.location_id,
          department_id: filters.department_id,
          group_company_id: selectedGroup?.company_id,
          group_location_id: selectedGroup?.location_id,
          group_department_id: selectedGroup?.department_id,
          min_tickets: minTickets,
          offset: ticketOffset,
          limit: ticketLimit,
        },
        controller.signal
      )
      .then((res) => {
        setTicketPage(res);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setTicketsError(extractApiErrorMessage(err, 'Unable to load requester tickets'));
        setTicketPage(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoadingTickets(false);
      });
    return () => controller.abort();
  }, [
    selectedPerson,
    selectedGroup,
    ticketOffset,
    filters.date_from,
    filters.date_to,
    filters.company_id,
    filters.location_id,
    filters.department_id,
    minTickets,
    allTime,
  ]);

  const handleInspectTickets = (
    person: ChronicRequesterPersonOut,
    group: ChronicLocationDepartmentGroup | null = null
  ) => {
    setSelectedPerson(person);
    setSelectedGroup(group);
    setTicketOffset(0);
  };

  const totalPersons = drilldown?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalPersons / limit));
  const currentPage = Math.floor(offset / limit) + 1;

  const totalTickets = ticketPage?.total ?? 0;
  const totalTicketPages = Math.max(1, Math.ceil(totalTickets / ticketLimit));
  const currentTicketPage = Math.floor(ticketOffset / ticketLimit) + 1;

  return (
    <div data-testid="chronic-requester-drilldown" className="space-y-4">
      {/* Controls & Summary Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-canvas/80 border border-line rounded-2xl p-3">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <label className="inline-flex items-center gap-1.5 font-medium text-ink">
            <span>Min Tickets:</span>
            <select
              aria-label="Minimum tickets threshold"
              value={minTickets}
              onChange={(e) => setMinTickets(Number(e.target.value))}
              className="px-2 py-1 rounded-lg bg-surface border border-line text-xs font-mono text-ink"
            >
              <option value={3}>3+</option>
              <option value={5}>5+</option>
              <option value={10}>10+</option>
            </select>
          </label>

          <label className="inline-flex items-center gap-1.5 cursor-pointer text-ink">
            <input
              type="checkbox"
              checked={includeLegacy}
              onChange={(e) => setIncludeLegacy(e.target.checked)}
              className="rounded border-line"
            />
            <span>Include Legacy</span>
          </label>

          <label className="inline-flex items-center gap-1.5 cursor-pointer text-ink">
            <input
              type="checkbox"
              checked={allTime}
              onChange={(e) => setAllTime(e.target.checked)}
              className="rounded border-line"
            />
            <span>All Time</span>
          </label>
        </div>

        {drilldown && (
          <div className="flex items-center gap-3 text-[11px] text-ink-subtle font-mono">
            <span>
              Requesters: <strong className="text-ink">{drilldown.total}</strong>
            </span>
            <span>
              Reconciled Tickets:{' '}
              <strong className="text-ink">{drilldown.reconciled_total_tickets}</strong>
            </span>
          </div>
        )}
      </div>

      {isLoading ? (
        <div className="py-8 flex items-center justify-center gap-2 text-xs text-ink-subtle font-mono">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Loading repeat-requester drilldown...</span>
        </div>
      ) : error ? (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : !drilldown || drilldown.items.length === 0 ? (
        <div className="py-8 text-center text-xs text-ink-subtle">
          No repeat requesters met the {minTickets}+ ticket threshold for this period.
        </div>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-canvas text-ink-subtle text-[11px] font-semibold border-y border-line">
                  <th className="py-2.5 px-3 w-8" />
                  <th className="py-2.5 px-3">Requester</th>
                  <th className="py-2.5 px-3 text-right">Total / Repeat</th>
                  <th className="py-2.5 px-3">Dominant Task</th>
                  <th className="py-2.5 px-3 text-right">Remote Fix %</th>
                  <th className="py-2.5 px-3">Training Suggestion</th>
                  <th className="py-2.5 px-3 text-right">Drilldown</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/60">
                {drilldown.items.map((person) => {
                  const isExpanded = expandedKey === person.identity_key;
                  const badge = IDENTITY_BADGE[person.identity_kind];
                  return (
                    <React.Fragment key={person.identity_key}>
                      <tr className="hover:bg-zinc-50/60 transition-colors">
                        <td className="py-3 px-3 align-middle">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedKey(isExpanded ? null : person.identity_key)
                            }
                            aria-label={`Toggle location groups for ${person.requester_name}`}
                            className="p-1 rounded-lg hover:bg-canvas text-ink-subtle"
                          >
                            {isExpanded ? (
                              <ChevronDown className="w-4 h-4" />
                            ) : (
                              <ChevronRight className="w-4 h-4" />
                            )}
                          </button>
                        </td>
                        <td className="py-3 px-3 align-middle">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-ink">{person.requester_name}</span>
                            <span
                              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${badge.className}`}
                            >
                              {badge.label}
                            </span>
                          </div>
                          <div className="text-[10px] text-ink-subtle mt-0.5">
                            {person.location_departments.length} location-dept group(s)
                          </div>
                        </td>
                        <td className="py-3 px-3 align-middle text-right font-mono">
                          <span className="font-bold text-amber-700">{person.total_tickets}</span>
                          <span className="text-ink-subtle"> ({person.repeat_incidents} repeat)</span>
                        </td>
                        <td className="py-3 px-3 align-middle font-semibold">
                          {person.dominant_task}
                        </td>
                        <td className="py-3 px-3 align-middle text-right font-mono">
                          {person.remote_resolution_pct != null
                            ? `${person.remote_resolution_pct}%`
                            : '—'}
                        </td>
                        <td className="py-3 px-3 align-middle text-orange-600 font-medium">
                          {person.training_suggestion}
                        </td>
                        <td className="py-3 px-3 align-middle text-right">
                          <button
                            type="button"
                            onClick={() => handleInspectTickets(person, null)}
                            className="px-2.5 py-1 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-[11px] font-semibold inline-flex items-center gap-1 press-fx"
                          >
                            <TicketIcon className="w-3 h-3" />
                            <span>Inspect Tickets</span>
                          </button>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-canvas/50">
                          <td colSpan={7} className="px-6 py-3">
                            <div className="text-[11px] font-bold uppercase tracking-wider text-ink-subtle mb-2 flex items-center gap-1.5">
                              <Users className="w-3.5 h-3.5" />
                              <span>Location &amp; Department Breakdown</span>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                              {person.location_departments.map((grp) => (
                                <button
                                  key={`${grp.company_id}-${grp.location_id}-${grp.department_id}`}
                                  type="button"
                                  onClick={() => handleInspectTickets(person, grp)}
                                  className="text-left p-2.5 rounded-xl bg-surface border border-line hover:border-zinc-400 transition-colors space-y-1"
                                >
                                  <div className="font-semibold text-ink text-xs">
                                    {grp.location} • {grp.department}
                                  </div>
                                  <div className="text-[10px] text-ink-subtle">
                                    {grp.company}
                                  </div>
                                  <div className="flex items-center justify-between text-[11px] font-mono pt-1">
                                    <span className="text-amber-700 font-bold">
                                      {grp.total_tickets} tickets
                                    </span>
                                    <span className="text-ink-subtle">{grp.dominant_task}</span>
                                  </div>
                                </button>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Person Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between pt-2 text-xs text-ink-subtle">
              <span>
                Page {currentPage} of {totalPages} ({totalPersons} requesters)
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={offset === 0}
                  onClick={() => setOffset(Math.max(0, offset - limit))}
                  className="px-2.5 py-1 rounded-lg border border-line bg-surface disabled:opacity-40 inline-flex items-center gap-1"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Prev</span>
                </button>
                <button
                  type="button"
                  disabled={offset + limit >= totalPersons}
                  onClick={() => setOffset(offset + limit)}
                  className="px-2.5 py-1 rounded-lg border border-line bg-surface disabled:opacity-40 inline-flex items-center gap-1"
                >
                  <span>Next</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* Ticket Drilldown Panel */}
      {selectedPerson && (
        <div
          data-testid="chronic-requester-ticket-drilldown"
          className="border border-line rounded-2xl bg-canvas/60 p-4 space-y-3 animate-fade-in"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-bold text-ink">
                Tickets for {selectedPerson.requester_name}
                {selectedGroup && (
                  <span className="text-ink-subtle font-normal">
                    {' '}
                    — {selectedGroup.location} • {selectedGroup.department}
                  </span>
                )}
              </h4>
              {selectedGroup && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedGroup(null);
                    setTicketOffset(0);
                  }}
                  className="text-[11px] text-orange-600 hover:underline font-medium"
                >
                  Show all location/department groups
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                setSelectedPerson(null);
                setSelectedGroup(null);
                setTicketPage(null);
              }}
              aria-label="Close ticket drilldown"
              className="p-1 rounded-lg hover:bg-surface text-ink-subtle hover:text-ink"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {isLoadingTickets ? (
            <div className="py-4 flex items-center gap-2 text-xs text-ink-subtle font-mono">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Loading requester tickets...</span>
            </div>
          ) : ticketsError ? (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{ticketsError}</span>
            </div>
          ) : !ticketPage || ticketPage.items.length === 0 ? (
            <p className="text-xs text-ink-subtle">No matching tickets found.</p>
          ) : (
            <>
              <div className="overflow-x-auto bg-surface rounded-xl border border-line">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-canvas text-ink-subtle text-[10px] font-semibold border-b border-line">
                      <th className="py-2 px-3">Ticket</th>
                      <th className="py-2 px-3">Task</th>
                      <th className="py-2 px-3">Status</th>
                      <th className="py-2 px-3">Location / Dept</th>
                      <th className="py-2 px-3">Date</th>
                      <th className="py-2 px-3">Technician</th>
                      <th className="py-2 px-3">Confirmed By</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line/60">
                    {ticketPage.items.map((t) => (
                      <tr key={t.id} className="hover:bg-zinc-50/60">
                        <td className="py-2 px-3 font-mono font-bold text-ink">
                          {t.ticket_code}
                        </td>
                        <td className="py-2 px-3 font-semibold">{t.task_code}</td>
                        <td className="py-2 px-3 font-mono">{t.status}</td>
                        <td className="py-2 px-3">
                          {t.location} • {t.department}
                        </td>
                        <td className="py-2 px-3 font-mono">{t.date_started}</td>
                        <td className="py-2 px-3">{t.technician || 'Unassigned'}</td>
                        <td className="py-2 px-3">{t.confirmed_by_name || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {totalTicketPages > 1 && (
                <div className="flex items-center justify-between text-xs text-ink-subtle">
                  <span>
                    Ticket Page {currentTicketPage} of {totalTicketPages} ({totalTickets} total)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={ticketOffset === 0}
                      onClick={() => setTicketOffset(Math.max(0, ticketOffset - ticketLimit))}
                      className="px-2.5 py-1 rounded-lg border border-line bg-surface disabled:opacity-40 inline-flex items-center gap-1"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      <span>Prev</span>
                    </button>
                    <button
                      type="button"
                      disabled={ticketOffset + ticketLimit >= totalTickets}
                      onClick={() => setTicketOffset(ticketOffset + ticketLimit)}
                      className="px-2.5 py-1 rounded-lg border border-line bg-surface disabled:opacity-40 inline-flex items-center gap-1"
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
      )}
    </div>
  );
};
