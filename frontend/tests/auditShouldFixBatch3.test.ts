// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useAppStore } from '../src/store/useAppStore';
import { ticketsApi } from '../src/api/client';
import type { Ticket } from '../src/types/ticket';

const sampleTicket: Ticket = {
  id: 'ticket-s1',
  ticketCode: 'T-2612-7001',
  company: 'Five Star Bus',
  companyCode: 'FSB',
  mode: 'SITE',
  department: 'Operations',
  departmentCode: 'OPS',
  requestor: 'Maria Santos',
  task: 'Printer Issue',
  taskCode: 'PRN-TS',
  description: 'Original description',
  month: 'December 2026',
  dateStarted: '2026-12-09',
  timeStarted: '08:00:00',
  status: 'PROG',
  priority: 'Medium',
  location: 'Pasay Terminal',
  locationCode: 'PSY',
  workedBy: 'IT Tech',
  workedById: 'u-1',
  assigned_tech_id: 'u-1',
  createdAt: '2026-12-09T08:00:00Z',
};

describe('Audit Should-Fix Batch 3: Persistence, Races & Hydration', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useAppStore.setState({
      currentUser: {
        id: 'u-1',
        name: 'IT Tech',
        email: 'it@example.com',
        role: 'it',
        title: 'IT Specialist',
        avatar: 'IT',
      },
      tickets: [sampleTicket],
      inspectedTicket: null,
      selectedTicketId: null,
      serverDictionaries: {
        companies: [{ id: 'comp-1', code: 'FSB', name: 'Five Star Bus' }],
        locations: [{ id: 'loc-1', code: 'PSY', name: 'Pasay Terminal' }],
        departments: [{ id: 'dept-1', code: 'OPS', name: 'Operations' }],
        tasks: [{ id: 'task-1', code: 'PRN-TS', name: 'Printer Issue' }],
        location_departments: [],
      },
      toasts: [],
    });
  });

  it('1. updateTicketMode persists via updateTicketStatusApi and updateTicketDescription rolls back on error', async () => {
    const statusSpy = vi.spyOn(useAppStore.getState(), 'updateTicketStatusApi').mockResolvedValue(true);
    await useAppStore.getState().updateTicketMode('ticket-s1', 'REM');
    expect(statusSpy).toHaveBeenCalledWith('ticket-s1', 'PROG', 'REM', 'PRN-TS');

    vi.spyOn(ticketsApi, 'updateServiceRecord').mockRejectedValueOnce(new Error('Server error'));
    await useAppStore.getState().updateTicketDescription('ticket-s1', 'Updated notes');
    expect(useAppStore.getState().tickets[0].description).toBe('Original description');
  });

  it('1b. updateTicketMode and updateTicketTask use service-record on CLSD/OPEN tickets to avoid 409 status transition errors', async () => {
    const statusSpy = vi.spyOn(useAppStore.getState(), 'updateTicketStatusApi').mockResolvedValue(true);
    const serviceSpy = vi.spyOn(ticketsApi, 'updateServiceRecord').mockResolvedValue({} as any);
    useAppStore.setState({
      tickets: [
        {
          ...useAppStore.getState().tickets[0],
          status: 'CLSD',
          mode: 'REM',
        },
      ],
    });

    await useAppStore.getState().updateTicketMode('ticket-s1', 'SITE');
    expect(serviceSpy).toHaveBeenCalledWith('ticket-s1', { mode: 'SITE' });
    expect(statusSpy).not.toHaveBeenCalled();
    expect(useAppStore.getState().tickets[0].mode).toBe('SITE');

    useAppStore.getState().updateTicketTask('ticket-s1', 'PRN-TS');
    expect(serviceSpy).toHaveBeenCalledWith('ticket-s1', { task_code: 'PRN-TS' });
    expect(statusSpy).not.toHaveBeenCalled();
  });

  it('2. fetchInspectedTicketApi ignores out-of-order stale response', async () => {
    let resolveFirst!: (val: any) => void;
    const firstPromise = new Promise((res) => {
      resolveFirst = res;
    });

    vi.spyOn(ticketsApi, 'getTicket')
      .mockReturnValueOnce(firstPromise as any)
      .mockResolvedValueOnce({
        id: 'ticket-s2',
        ticket_code: 'T-2612-7002',
        company_id: 'comp-1',
        location_id: 'loc-1',
        department_id: 'dept-1',
        requester_name: 'Second User',
        task_code: 'PRN-TS',
        description: 'Second ticket',
        mode: 'REM',
        month: 'December 2026',
        date_started: '2026-12-09',
        date_finished: null,
        time_started: '09:00:00',
        time_finished: null,
        duration: null,
        status: 'OPEN',
        assigned_tech_id: null,
        user_confirmed_at: null,
        created_at: '2026-12-09T09:00:00Z',
      });

    useAppStore.setState({ selectedTicketId: 'ticket-s1' });
    const p1 = useAppStore.getState().fetchInspectedTicketApi('ticket-s1');

    useAppStore.setState({ selectedTicketId: 'ticket-s2' });
    const p2 = useAppStore.getState().fetchInspectedTicketApi('ticket-s2');
    await p2;

    expect(useAppStore.getState().inspectedTicket?.id).toBe('ticket-s2');

    // Now resolve the stale first request; it must not overwrite ticket-s2
    useAppStore.setState({ selectedTicketId: 'ticket-s1' });
    resolveFirst({
      id: 'ticket-s1',
      ticket_code: 'T-2612-7001',
      company_id: 'comp-1',
      location_id: 'loc-1',
      department_id: 'dept-1',
      requester_name: 'First User',
      task_code: 'PRN-TS',
      description: 'First ticket',
      mode: 'SITE',
      month: 'December 2026',
      date_started: '2026-12-09',
      date_finished: null,
      time_started: '08:00:00',
      time_finished: null,
      duration: null,
      status: 'PROG',
      assigned_tech_id: 'u-1',
      user_confirmed_at: null,
      created_at: '2026-12-09T08:00:00Z',
    });
    const staleResult = await p1;
    expect(staleResult).toBeNull();
    expect(useAppStore.getState().inspectedTicket?.id).toBe('ticket-s2');
  });

  it('3. hydrateKioskEmployeeTickets skips redundant trackTicket calls when fetchMyEmployeeTickets succeeds', async () => {
    const fetchMySpy = vi.spyOn(useAppStore.getState(), 'fetchMyEmployeeTickets').mockResolvedValue(true);
    const trackSpy = vi.spyOn(ticketsApi, 'trackTicket');

    useAppStore.setState({
      employeeMatchToken: 'match-123',
      employeeTickets: [sampleTicket],
    });

    await useAppStore.getState().hydrateKioskEmployeeTickets();
    expect(fetchMySpy).toHaveBeenCalledTimes(1);
    expect(trackSpy).not.toHaveBeenCalled();
  });
});
