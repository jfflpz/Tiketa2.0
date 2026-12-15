// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { ChronicRequestorDrilldownSection } from '../src/features/reports/components/tables/ChronicRequestorDrilldownSection';
import {
  reportsApi,
  type ChronicRequesterDrilldownResponse,
  type ChronicRequesterTicketPage,
} from '../src/api/client';

vi.mock('../src/api/client', async () => {
  const actual = await vi.importActual<typeof import('../src/api/client')>('../src/api/client');
  return {
    ...actual,
    reportsApi: {
      ...actual.reportsApi,
      getChronicRequestersDrilldown: vi.fn(),
      getChronicRequesterTickets: vi.fn(),
    },
  };
});

const sampleDrilldown: ChronicRequesterDrilldownResponse = {
  date_from: '2026-12-01',
  date_to: '2026-12-31',
  all_time: false,
  threshold: 3,
  total: 25,
  offset: 0,
  limit: 20,
  reconciled_total_tickets: 14,
  items: [
    {
      identity_key: 'emp:req-1',
      identity_kind: 'employee',
      is_verified_identity: true,
      requester_id: 'req-1',
      employee_id: 'emp-1',
      requester_name: 'Maria Santos',
      total_tickets: 6,
      repeat_incidents: 4,
      dominant_task: 'PRN-TS',
      remote_resolution_pct: 50,
      training_suggestion: 'Provide Thermal Printer Paper-Jam SOP',
      location_departments: [
        {
          company_id: 'comp-1',
          company: 'Five Star Bus',
          location_id: 'loc-1',
          location: 'Pasay Terminal',
          department_id: 'dept-1',
          department: 'Operations',
          total_tickets: 4,
          repeat_incidents: 3,
          completed_tickets: 4,
          dominant_task: 'PRN-TS',
          remote_resolution_pct: 50,
        },
        {
          company_id: 'comp-1',
          company: 'Five Star Bus',
          location_id: 'loc-2',
          location: 'Cubao Terminal',
          department_id: 'dept-2',
          department: 'Ticketing',
          total_tickets: 2,
          repeat_incidents: 1,
          completed_tickets: 2,
          dominant_task: 'NET-CFG',
          remote_resolution_pct: 50,
        },
      ],
    },
  ],
};

const sampleTicketsPage: ChronicRequesterTicketPage = {
  identity_key: 'emp:req-1',
  date_from: '2026-12-01',
  date_to: '2026-12-31',
  all_time: false,
  threshold: 3,
  total: 12,
  offset: 0,
  limit: 10,
  items: [
    {
      id: 't-1',
      ticket_code: 'T-2612-3001',
      task_code: 'PRN-TS',
      status: 'CLSD',
      mode: 'SITE',
      date_started: '2026-12-05',
      date_finished: '2026-12-05',
      duration: 1.5,
      company_id: 'comp-1',
      company: 'Five Star Bus',
      location_id: 'loc-1',
      location: 'Pasay Terminal',
      department_id: 'dept-1',
      department: 'Operations',
      requester_id: 'req-1',
      employee_id: 'emp-1',
      requester_name: 'Maria Santos',
      reporter_name: 'Juan Dela Cruz',
      technician: 'Tech Alex',
      confirmed_by_name: 'Maria Santos',
      closure_reason: 'requester_confirmed',
      created_at: '2026-12-05T08:00:00Z',
    },
  ],
};

describe('Sub-sprint 4 F-E3: Repeat-Requester Drilldown & Pagination UI', () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('1. renders aggregated persons, location-dept breakdown, and paginates persons', async () => {
    vi.mocked(reportsApi.getChronicRequestersDrilldown).mockResolvedValue(sampleDrilldown);

    render(
      <ChronicRequestorDrilldownSection
        filters={{ date_from: '2026-12-01', date_to: '2026-12-31' }}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Maria Santos')).toBeTruthy();
    });

    expect(screen.getByText('Employee')).toBeTruthy();
    expect(screen.getByText('14')).toBeTruthy();
    expect(screen.getByText(/Page 1 of 2/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Toggle location groups for Maria Santos/i }));
    expect(screen.getByText('Pasay Terminal • Operations')).toBeTruthy();
    expect(screen.getByText('Cubao Terminal • Ticketing')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Next/i }));
    await waitFor(() => {
      expect(reportsApi.getChronicRequestersDrilldown).toHaveBeenLastCalledWith(
        expect.objectContaining({ offset: 20, limit: 20 }),
        expect.any(AbortSignal)
      );
    });
  });

  it('2. drills down into requester tickets by group and paginates tickets', async () => {
    vi.mocked(reportsApi.getChronicRequestersDrilldown).mockResolvedValue(sampleDrilldown);
    vi.mocked(reportsApi.getChronicRequesterTickets).mockResolvedValue(sampleTicketsPage);

    render(
      <ChronicRequestorDrilldownSection
        filters={{ date_from: '2026-12-01', date_to: '2026-12-31' }}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Maria Santos')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /Toggle location groups for Maria Santos/i }));
    fireEvent.click(screen.getByText('Pasay Terminal • Operations'));

    await waitFor(() => {
      expect(reportsApi.getChronicRequesterTickets).toHaveBeenCalledWith(
        expect.objectContaining({
          identity_key: 'emp:req-1',
          group_company_id: 'comp-1',
          group_location_id: 'loc-1',
          group_department_id: 'dept-1',
          offset: 0,
          limit: 10,
        }),
        expect.any(AbortSignal)
      );
      expect(screen.getByText('T-2612-3001')).toBeTruthy();
    });

    expect(screen.getByText(/Ticket Page 1 of 2/i)).toBeTruthy();
    const nextButtons = screen.getAllByRole('button', { name: /Next/i });
    fireEvent.click(nextButtons[nextButtons.length - 1]);

    await waitFor(() => {
      expect(reportsApi.getChronicRequesterTickets).toHaveBeenLastCalledWith(
        expect.objectContaining({ offset: 10, limit: 10 }),
        expect.any(AbortSignal)
      );
    });
  });

  it('3. updates query parameters when threshold, include_legacy, or all_time change', async () => {
    vi.mocked(reportsApi.getChronicRequestersDrilldown).mockResolvedValue(sampleDrilldown);

    render(
      <ChronicRequestorDrilldownSection
        filters={{ date_from: '2026-12-01', date_to: '2026-12-31' }}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Maria Santos')).toBeTruthy();
    });

    fireEvent.change(screen.getByLabelText(/Minimum tickets threshold/i), {
      target: { value: '5' },
    });
    fireEvent.click(screen.getByLabelText(/Include Legacy/i));
    fireEvent.click(screen.getByLabelText(/All Time/i));

    await waitFor(() => {
      expect(reportsApi.getChronicRequestersDrilldown).toHaveBeenLastCalledWith(
        expect.objectContaining({
          min_tickets: 5,
          include_legacy: false,
          all_time: true,
          date_from: undefined,
          date_to: undefined,
        }),
        expect.any(AbortSignal)
      );
    });
  });
});
