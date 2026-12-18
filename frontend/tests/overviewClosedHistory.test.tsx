// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import { ITOverviewDashboard } from '../src/features/overview/ITOverviewDashboard';
import { useAppStore } from '../src/store/useAppStore';
import { ticketsApi, type StaffTicketResponse } from '../src/api/client';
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
      getIncompleteSummary: vi.fn().mockResolvedValue(null),
    },
    ticketsApi: {
      ...actual.ticketsApi,
      getHistory: vi.fn().mockResolvedValue([]),
      getQueue: vi.fn().mockResolvedValue([]),
    },
  };
});

const activeReslTicket: Ticket = {
  id: 'ticket-resl-1',
  ticketCode: 'T-2612-101',
  company: 'Five Star Bus',
  companyCode: 'FS',
  mode: 'REM',
  department: 'Operations',
  departmentCode: 'OPS',
  requestor: 'Maria Santos',
  task: 'Printer Troubleshooting',
  taskCode: 'PRN-TS',
  description: 'Active resolved ticket in queue',
  month: 'December 2026',
  dateStarted: '2026-12-10',
  dateFinished: '2026-12-10',
  timeStarted: '08:00:00',
  status: 'RESL',
  location: 'Pasay Terminal',
  locationCode: 'PSY',
  workedBy: 'Tech One',
  workedById: 'it-1',
  assigned_tech_id: 'it-1',
  priority: 'Medium',
  createdAt: '2026-12-10T08:00:00Z',
};

const closedHistoryRow: StaffTicketResponse = {
  id: 'ticket-clsd-hist-1',
  ticket_code: 'T-2611-055',
  company_id: 'comp-1',
  location_id: 'loc-1',
  department_id: 'dept-1',
  requester_name: 'Juan Dela Cruz',
  task_code: 'PRN-TS',
  description: 'Historical closed repair',
  mode: 'SITE',
  month: 'November 2026',
  date_started: '2026-11-20',
  date_finished: '2026-11-20',
  time_started: '09:00:00',
  time_finished: '09:30:00',
  duration: '0.5000',
  status: 'CLSD',
  assigned_tech_id: 'it-1',
  collaborator_ids: ['it-1'],
  user_confirmed_at: '2026-11-20T09:30:00Z',
  created_at: '2026-11-20T09:00:00Z',
};

describe('ITOverviewDashboard historical CLSD merge', () => {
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
      tickets: [activeReslTicket],
      savedRepairNotes: [],
      itTeamMembers: [{ id: 'it-1', name: 'Tech One' } as any],
      serverDictionaries: {
        companies: [{ id: 'comp-1', code: 'FS', name: 'Five Star Bus' }],
        locations: [{ id: 'loc-1', code: 'PSY', name: 'Pasay Terminal' }],
        departments: [{ id: 'dept-1', code: 'OPS', name: 'Operations' }],
        tasks: [{ code: 'PRN-TS', name: 'Printer Troubleshooting', default_risk: 'Medium', is_active: true }] as any,
        location_departments: [],
      },
      fetchQueueApi: vi.fn().mockResolvedValue(true),
      fetchKPIsApi: vi.fn().mockResolvedValue(undefined),
      fetchSavedRepairNotes: vi.fn().mockResolvedValue(undefined),
      fetchITMembers: vi.fn().mockResolvedValue(undefined),
      fetchDictionaries: vi.fn().mockResolvedValue(undefined),
      setActiveView: vi.fn(),
    });
  });

  it('merges historical CLSD tickets into Resolved Output and deduplicates active IDs', async () => {
    vi.mocked(ticketsApi.getHistory).mockResolvedValueOnce([
      closedHistoryRow,
      { ...closedHistoryRow, id: activeReslTicket.id, ticket_code: activeReslTicket.ticketCode },
    ]);

    render(<ITOverviewDashboard />);

    await waitFor(() => {
      expect(ticketsApi.getHistory).toHaveBeenCalledWith({
        technician_id: 'it-1',
        status: 'CLSD',
        limit: 2000,
      });
    });

    await waitFor(() => {
      expect(screen.getByText('2 Tickets')).toBeTruthy();
    });
  });
});
