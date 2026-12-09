import { useEffect, useState, useRef, useCallback } from 'react';
import type { Ticket } from '../../../../types/ticket';
import type { StaffTicketResponse } from '../../../../api/client';
import { mapStaffTicket } from '../../../../utils/mapStaffTicket';
import { useAppStore } from '../../../../store/useAppStore';

export type HubTicketFetcher = (params: {
  location_id: string;
  status?: string;
  order: 'asc' | 'desc';
  limit: number;
  offset: number;
}) => Promise<StaffTicketResponse[]>;

export interface UseHubTicketQueryOptions<TFilter extends string> {
  hubId: string;
  initialFilter: TFilter;
  fetcher: HubTicketFetcher;
  errorFallback: string;
  pageSize?: number;
}

export function useHubTicketQuery<TFilter extends string>({
  hubId,
  initialFilter,
  fetcher,
  errorFallback,
  pageSize = 10,
}: UseHubTicketQueryOptions<TFilter>) {
  const serverDictionaries = useAppStore((state) => state.serverDictionaries);
  const itTeamMembers = useAppStore((state) => state.itTeamMembers);
  const hubSummariesVersion = useAppStore((state) => state.hubSummariesVersion);

  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [isStale, setIsStale] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState<number>(1);
  const [statusFilter, setStatusFilter] = useState<TFilter>(initialFilter);
  const [hasMore, setHasMore] = useState<boolean>(false);

  const seqRef = useRef<number>(0);
  const queryCacheRef = useRef<Map<string, { tickets: Ticket[]; hasMore: boolean }>>(new Map());

  useEffect(() => {
    return () => {
      seqRef.current++;
    };
  }, []);

  const loadTickets = useCallback(
    async (isManual = false) => {
      const currentSeq = ++seqRef.current;
      const currentQueryKey = `${hubId}:${statusFilter}:${page}`;
      if (isManual) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }
      setError(null);

      try {
        const data = await fetcher({
          location_id: hubId,
          status: statusFilter === 'ALL' ? undefined : statusFilter,
          order: 'desc',
          limit: pageSize + 1,
          offset: (page - 1) * pageSize,
        });

        if (currentSeq !== seqRef.current) return;

        if (Array.isArray(data)) {
          const more = data.length > pageSize;
          const pageItems = more ? data.slice(0, pageSize) : data;
          const mapped = pageItems.map((row) =>
            mapStaffTicket(
              row,
              serverDictionaries,
              itTeamMembers.find((m) => m.id === row.assigned_tech_id)?.name
            )
          );
          queryCacheRef.current.set(currentQueryKey, { tickets: mapped, hasMore: more });
          setTickets(mapped);
          setHasMore(more);
          setIsStale(false);
        } else {
          queryCacheRef.current.set(currentQueryKey, { tickets: [], hasMore: false });
          setTickets([]);
          setHasMore(false);
          setIsStale(false);
        }
      } catch (err: unknown) {
        if (currentSeq !== seqRef.current) return;
        const msg = err instanceof Error ? err.message : errorFallback;
        setError(msg);

        const cached = queryCacheRef.current.get(currentQueryKey);
        if (cached) {
          setTickets(cached.tickets);
          setHasMore(cached.hasMore);
          setIsStale(true);
        } else {
          setTickets([]);
          setHasMore(false);
          setIsStale(false);
        }
      } finally {
        if (currentSeq === seqRef.current) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [hubId, page, pageSize, statusFilter, serverDictionaries, itTeamMembers, fetcher, errorFallback]
  );

  const handleStatusFilterChange = (newStatus: TFilter) => {
    setStatusFilter(newStatus);
    setPage(1);
  };

  useEffect(() => {
    setPage(1);
  }, [hubId]);

  useEffect(() => {
    queryCacheRef.current.clear();
    loadTickets();
  }, [loadTickets, hubSummariesVersion]);

  useEffect(() => {
    if (!isLoading && page > 1 && tickets.length === 0) {
      setPage((p) => Math.max(1, p - 1));
    }
  }, [isLoading, page, tickets.length]);

  return {
    tickets,
    isLoading,
    isRefreshing,
    isStale,
    error,
    page,
    setPage,
    pageSize,
    statusFilter,
    handleStatusFilterChange,
    hasMore,
    loadTickets,
  };
}
