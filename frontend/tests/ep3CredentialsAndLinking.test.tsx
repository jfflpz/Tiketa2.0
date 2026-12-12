// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { ITOverviewDashboard } from '../src/features/overview/ITOverviewDashboard';
import { JobLogSheetView } from '../src/features/joblogs/JobLogSheetView';
import { TicketListsView } from '../src/features/tickets/TicketListsView';
import { useAppStore } from '../src/store/useAppStore';
import { directoryApi, ticketsApi } from '../src/api/client';
import type { Ticket } from '../src/types/ticket';

global.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as any;

vi.mock('../src/api/client', async () => {
  const actual = await vi.importActual<typeof import('../src/api/client')>('../src/api/client');
  return {
    ...actual,
    directoryApi: {
      ...actual.directoryApi,
      getIncompleteSummary: vi.fn(),
      listIncompleteEmails: vi.fn().mockResolvedValue([]),
      completeEmail: vi.fn(),
      listRequesters: vi.fn().mockResolvedValue([]),
      lookupEmployee: vi.fn(),
    },
    ticketsApi: {
      ...actual.ticketsApi,
      getHistory: vi.fn().mockResolvedValue([]),
      getQueue: vi.fn().mockResolvedValue([]),
      linkRequester: vi.fn(),
    },
  };
});

const linkedTicket: Ticket = {
  id: 'ticket-linked-1',
  ticketCode: 'T-2612-101',
  company: 'Five Star Bus',
  companyCode: 'FS',
  mode: 'REM',
  department: 'Operations',
  departmentCode: 'OPS',
  requestor: 'Maria Santos',
  requesterId: 'req-101',
  task: 'Printer Troubleshooting',
  taskCode: 'PRN-TS',
  description: 'Verified linked log',
  month: 'December 2026',
  dateStarted: '2026-12-01',
  timeStarted: '08:00:00',
  status: 'CLSD',
  location: 'Pasay Terminal',
  locationCode: 'PSY',
  workedBy: 'Tech One',
  workedById: 'it-1',
  priority: 'Medium',
  createdAt: '2026-12-01T08:00:00Z',
};

const unlinkedTicket: Ticket = {
  ...linkedTicket,
  id: 'ticket-unlinked-2',
  ticketCode: 'T-2612-901',
  requestor: 'Crew Missing',
  requesterId: null,
  description: 'Historical imported log',
  status: 'OPEN',
};

describe('EP3 F-R4: Incomplete Credentials Drawer & Historical Ticket Linking', () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({
      currentUser: {
        id: 'it-1',
        name: 'Tech One',
        email: 'tech@fivestarbus.com',
        role: 'it',
      } as any,
      tickets: [linkedTicket, unlinkedTicket],
      savedRepairNotes: [],
      itTeamMembers: [],
      serverDictionaries: {
        companies: [{ id: 'comp-1', code: 'FS', name: 'Five Star Bus' }],
        locations: [{ id: 'loc-1', code: 'PSY', name: 'Pasay Terminal' }],
        departments: [{ id: 'dept-1', code: 'OPS', name: 'Operations' }],
        tasks: [],
        location_departments: [],
      },
      searchQuery: '',
      queueFilter: 'ALL',
      locationFilter: 'ALL',
      toasts: [],
      fetchQueueApi: vi.fn().mockResolvedValue(true),
      fetchKPIsApi: vi.fn().mockResolvedValue(undefined),
      fetchSavedRepairNotes: vi.fn().mockResolvedValue(undefined),
      fetchITMembers: vi.fn().mockResolvedValue(undefined),
      fetchDictionaries: vi.fn().mockResolvedValue(undefined),
      setActiveView: vi.fn(),
    });
  });

  it('shows incomplete credentials warning banner and completes missing email via drawer', async () => {
    vi.mocked(directoryApi.getIncompleteSummary)
      .mockResolvedValueOnce({
        missing_email_employees: 1,
        missing_email_requesters: 0,
        unlinked_tickets: 2,
        unpromoted_nonemployees: 1,
      })
      .mockResolvedValueOnce({
        missing_email_employees: 0,
        missing_email_requesters: 0,
        unlinked_tickets: 2,
        unpromoted_nonemployees: 1,
      });

    vi.mocked(directoryApi.listIncompleteEmails).mockResolvedValueOnce([
      {
        kind: 'employee',
        record_id: 'emp-5501',
        identifier: '5501',
        full_name: 'Crew Missing Email',
        company_name: 'Five Star Bus',
        location_name: 'Pasay Terminal',
        department_name: 'Operations',
      },
    ]);
    vi.mocked(directoryApi.completeEmail).mockResolvedValueOnce({
      kind: 'employee',
      record_id: 'emp-5501',
      identifier: '5501',
      full_name: 'Crew Missing Email',
      company_name: 'Five Star Bus',
      location_name: 'Pasay Terminal',
      department_name: 'Operations',
    });

    render(<ITOverviewDashboard />);

    await waitFor(() => {
      expect(screen.getByText(/profiles missing email/i)).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /Complete Missing Emails/i }));

    await waitFor(() => {
      expect(screen.getByText('Crew Missing Email')).toBeTruthy();
    });

    fireEvent.change(screen.getByLabelText(/Email for Crew Missing Email/i), {
      target: { value: 'crew5501@fivestarbus.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save Email/i }));

    await waitFor(() => {
      expect(directoryApi.completeEmail).toHaveBeenCalledWith({
        kind: 'employee',
        record_id: 'emp-5501',
        email: 'crew5501@fivestarbus.com',
      });
    });

    await waitFor(() => {
      expect(screen.queryByText('Crew Missing Email')).toBeNull();
    });
  });

  it('filters unlinked historical tickets and batch-links via JobLogSheetView', async () => {
    useAppStore.setState({
      currentUser: {
        id: 'admin-1',
        name: 'Admin User',
        email: 'admin@fivestarbus.com',
        role: 'admin',
      } as any,
    });

    vi.mocked(ticketsApi.getHistory).mockResolvedValue([
      {
        id: 'ticket-unlinked-2',
        ticket_code: 'T-2612-901',
        company_id: 'comp-1',
        location_id: 'loc-1',
        department_id: 'dept-1',
        requester_name: 'Crew Missing',
        requester_id: null,
        task_code: 'PRN-TS',
        description: 'Historical imported log',
        mode: 'REM',
        month: 'December 2026',
        date_started: '2026-12-01',
        date_finished: '2026-12-01',
        time_started: '08:00:00',
        time_finished: '09:00:00',
        duration: 1,
        status: 'CLSD',
        assigned_tech_id: 'it-1',
        user_confirmed_at: null,
        created_at: '2026-12-01T08:00:00Z',
      },
    ]);

    vi.mocked(directoryApi.listRequesters).mockResolvedValue([
      {
        id: 'req-5501',
        requester_type: 'employee',
        employee_record_id: 'emp-5501',
        external_ref: null,
        full_name: 'Crew Linked',
        email: 'crew@fivestarbus.com',
        company_id: 'comp-1',
        location_id: 'loc-1',
        department_id: 'dept-1',
        is_active: true,
      },
    ]);

    vi.mocked(ticketsApi.linkRequester).mockResolvedValue({
      linked_count: 2,
      ticket_ids: ['ticket-unlinked-2', 'ticket-unlinked-3'],
      requester_id: 'req-5501',
      employee_id: 'emp-5501',
      requester_name: 'Crew Linked',
    });

    render(<JobLogSheetView />);

    await waitFor(() => {
      expect(screen.getByText('T-2612-901')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /Unlinked Only/i }));
    fireEvent.click(screen.getByLabelText(/Link requester for T-2612-901/i));

    await waitFor(() => {
      expect(screen.getByText('Crew Linked')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /^Link Requester$/i }));

    await waitFor(() => {
      expect(ticketsApi.linkRequester).toHaveBeenCalledWith({
        ticket_id: 'ticket-unlinked-2',
        target_kind: 'requester',
        target_id: 'req-5501',
        batch_matching_scope: true,
      });
    });
  });

  it('supports Unlinked Only filtering and Link modal trigger in TicketListsView', async () => {
    render(<TicketListsView />);

    expect(screen.getByText('T-2612-101')).toBeTruthy();
    expect(screen.getByText('T-2612-901')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Unlinked Only \(1\)/i }));

    expect(screen.queryByText('T-2612-101')).toBeNull();
    expect(screen.getByText('T-2612-901')).toBeTruthy();
    expect(screen.getByLabelText(/Link requester for T-2612-901/i)).toBeTruthy();
  });

  it('allows regular IT tech to view and link unassigned unlinked history when Unlinked Only is active', async () => {
    vi.mocked(ticketsApi.getHistory)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          id: 'ticket-legacy-unassigned',
          ticket_code: 'T-2612-955',
          company_id: 'comp-1',
          location_id: 'loc-1',
          department_id: 'dept-1',
          requester_name: 'Legacy Walkin',
          requester_id: null,
          task_code: 'PRN-TS',
          description: 'Unassigned legacy closed ticket',
          mode: 'REM',
          month: 'December 2026',
          date_started: '2026-12-01',
          date_finished: '2026-12-01',
          time_started: '08:00:00',
          time_finished: '09:00:00',
          duration: 1,
          status: 'CLSD',
          assigned_tech_id: null,
          user_confirmed_at: null,
          created_at: '2026-12-01T08:00:00Z',
        },
      ]);

    render(<JobLogSheetView />);

    await waitFor(() => {
      expect(ticketsApi.getHistory).toHaveBeenCalledWith(
        expect.objectContaining({ technician_id: 'it-1' })
      );
    });

    fireEvent.click(screen.getByRole('button', { name: /Unlinked Only/i }));

    await waitFor(() => {
      expect(screen.getByText('T-2612-955')).toBeTruthy();
    });

    expect(ticketsApi.getHistory).toHaveBeenLastCalledWith(
      expect.objectContaining({
        technician_id: undefined,
        unlinked_only: true,
      })
    );
  });
});
