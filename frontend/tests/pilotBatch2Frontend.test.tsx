// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { TicketDelegationsPanel } from '../src/components/tickets/TicketDelegationsPanel';
import { JobLogDrawerRecordForm } from '../src/components/tickets/drawer/JobLogDrawerRecordForm';
import { MonthlySlaTable } from '../src/features/reports/components/tables/MonthlySlaTable';
import { StaffUtilizationTable } from '../src/features/reports/components/tables/StaffUtilizationTable';
import { TransitLagTable } from '../src/features/reports/components/tables/TransitLagTable';
import { formatDaysHMS, formatDurationHMS, formatMinutesHMS } from '../src/utils/timeFormat';
import { useAppStore } from '../src/store/useAppStore';
import { directoryApi, ticketsApi, type DictionariesResponse, type RequesterItem } from '../src/api/client';
import type { Ticket } from '../src/types/ticket';
import type { TeamMember } from '../src/types/team';

const dicts: DictionariesResponse = {
  companies: [{ id: 'comp-1', code: 'FS', name: 'Five Star Bus Co.' }],
  locations: [{ id: 'loc-psy', code: 'PSY', name: 'Pasay' }],
  departments: [{ id: 'dept-na', code: 'N/A', name: 'N/A' }],
  tasks: [{ id: 't1', code: 'PRN-TS', name: 'Printer Troubleshooting' }],
  location_departments: [],
};

describe('Pilot Batch 2 Frontend (#16 ext, #17, #18)', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    useAppStore.setState({
      currentUser: {
        id: 'u-sup-1',
        name: 'Supervisor One',
        username: 'sup1',
        email: 'sup1@fivestar.com',
        role: 'supervisor',
        title: 'Supervisor',
        avatar: 'SO',
      },
      serverDictionaries: dicts,
      ticketDelegations: {},
      fetchQueueApi: vi.fn().mockResolvedValue(undefined),
      fetchInspectedTicketApi: vi.fn().mockResolvedValue(undefined),
    });
  });

  it('#16 searches recorded non-employees by ID ref, previews owner name, and grants delegation', async () => {
    const nonEmp: RequesterItem = {
      id: 'ne-uuid-1',
      requester_type: 'nonemployee',
      external_ref: 'NE-8801',
      full_name: 'Partner Liaison',
      email: 'liaison@partner.com',
      company_id: 'comp-1',
      location_id: 'loc-psy',
      department_id: 'dept-na',
      is_active: true,
    };

    vi.spyOn(ticketsApi, 'listDelegations').mockResolvedValue([]);
    vi.spyOn(directoryApi, 'listRequesters').mockResolvedValue([nonEmp]);
    const grantSpy = vi.spyOn(ticketsApi, 'grantDelegation').mockResolvedValue({
      id: 'del-ne-1',
      ticket_id: 'ticket-1',
      delegate_employee_id: null,
      delegate_requester_id: nonEmp.id,
      delegate_external_ref: 'NE-8801',
      delegate_type: 'nonemployee',
      delegate_name: 'Partner Liaison',
      can_track: true,
      can_confirm: true,
      created_at: '2026-12-16T00:00:00Z',
    });

    render(<TicketDelegationsPanel ticketId="ticket-1" canManage={true} />);

    fireEvent.click(screen.getByRole('button', { name: /Add Delegate/i }));
    fireEvent.change(screen.getByPlaceholderText('e.g. FS-1042'), {
      target: { value: 'NE-8801' },
    });

    const preview = await screen.findByTestId('delegate-owner-preview');
    expect(preview.textContent).toContain('Partner Liaison');
    expect(preview.textContent).toContain('NE-8801');

    fireEvent.click(screen.getByLabelText(/Can Confirm \/ Reopen Closure/i));
    fireEvent.click(screen.getByRole('button', { name: /Grant Delegation/i }));

    await waitFor(() => {
      expect(grantSpy).toHaveBeenCalledWith(
        'ticket-1',
        expect.objectContaining({
          delegate_external_ref: 'NE-8801',
          delegate_requester_id: nonEmp.id,
          can_track: true,
          can_confirm: true,
        }),
        null
      );
      expect(screen.getByText('Partner Liaison')).toBeTruthy();
      expect(screen.getByText('Non-Employee')).toBeTruthy();
    });
  });

  it('#17 formats durations cleanly in hours, minutes, and seconds without decimals', () => {
    expect(formatDurationHMS(1 + 1 / 60 + 5 / 3600)).toBe('1h 1m 5s');
    expect(formatMinutesHMS(12.5)).toBe('12m 30s');
    expect(formatDaysHMS(1.5)).toBe('36h');
    expect(formatDaysHMS(-0.5)).toBe('-12h');

    render(
      <>
        <MonthlySlaTable
          data={[
            {
              month: 'December 2026',
              totalRequests: 10,
              completed: 9,
              pending: 1,
              completionRate: 90,
              remoteMode: 4,
              siteMode: 5,
              avgResolutionHours: 1.5,
              sameDayResolutionRate: 80,
              slaComplianceRate: 90,
            },
          ]}
        />
        <StaffUtilizationTable
          data={[
            {
              technician: 'Tech A',
              totalAssigned: 5,
              completed: 5,
              pending: 0,
              totalHoursLogged: 2.25,
              avgTimePerTask: 0.45,
              primaryLocation: 'Pasay',
              mostFrequentTask: 'PRN-TS',
            },
          ]}
        />
        <TransitLagTable
          data={[
            {
              location: 'Pasay',
              supportMode: 'SITE',
              completedTickets: 3,
              meanLaborMins: 15.5,
              meanTurnaroundDays: 1.25,
              meanTransitLagDays: 0.5,
              lagToLaborRatio: 2,
              dataReviewRequired: false,
              recommendedAction: 'Monitor',
            },
          ]}
        />
      </>
    );

    expect(screen.getByText('1h 30m')).toBeTruthy();
    expect(screen.getByText('2h 15m')).toBeTruthy();
    expect(screen.getByText('27m')).toBeTruthy();
    expect(screen.getByText('15m 30s')).toBeTruthy();
    expect(screen.getByText('30h')).toBeTruthy();
    expect(screen.getByText('12h')).toBeTruthy();
    expect(screen.queryByText(/hrs/i)).toBeNull();
  });

  it('#18 allows editing mode, technician, description, and timestamps later on closed job log records', async () => {
    const updateSpy = vi.spyOn(ticketsApi, 'updateServiceRecord').mockResolvedValue({} as any);
    const members: TeamMember[] = [
      {
        id: 'u-sup-1',
        name: 'Supervisor One',
        username: 'sup1',
        email: 'sup1@fivestar.com',
        role: 'Supervisor',
        systemRole: 'supervisor',
        avatar: 'SO',
        department: 'IT',
        status: 'active',
        availabilityStatus: 'available',
        primaryLocation: 'Pasay',
        ticketsClosed: 1,
        activeTickets: 0,
        flameScore: 50,
        is_active: true,
      },
      {
        id: 'u-it-2',
        name: 'Tech Two',
        username: 'tech2',
        email: 'tech2@fivestar.com',
        role: 'IT Support',
        systemRole: 'it',
        avatar: 'TT',
        department: 'IT',
        status: 'active',
        availabilityStatus: 'available',
        primaryLocation: 'Pasay',
        ticketsClosed: 2,
        activeTickets: 0,
        flameScore: 60,
        is_active: true,
      },
    ];
    const closedPastTicket: Ticket = {
      id: 't-past-1',
      ticketCode: 'T-2612-0900',
      company: 'Five Star Bus Co.',
      companyCode: 'FS',
      companyId: 'comp-1',
      mode: 'SITE',
      department: 'N/A',
      departmentCode: 'N/A',
      departmentId: 'dept-na',
      requestor: 'Unspecified',
      task: 'Printer Troubleshooting',
      taskCode: 'PRN-TS',
      description: '',
      month: 'December 2026',
      dateStarted: '2026-12-16',
      timeStarted: '09:00:00',
      dateFinished: '2026-12-16',
      timeFinished: '09:00:00',
      duration: 0,
      status: 'CLSD',
      location: 'Pasay',
      locationCode: 'PSY',
      locationId: 'loc-psy',
      workedBy: 'Supervisor One',
      workedById: 'u-sup-1',
      assigned_tech_id: 'u-sup-1',
      priority: 'Low',
      createdAt: '2026-12-16T01:00:00Z',
    };

    render(
      <JobLogDrawerRecordForm
        ticket={closedPastTicket}
        isAdmin={true}
        itTeamMembers={members}
        onAssignTicket={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Edit Record' }));
    fireEvent.change(screen.getByLabelText('Edit Support Mode'), { target: { value: 'REM' } });
    fireEvent.change(screen.getByLabelText('Edit Worked By'), { target: { value: 'u-it-2' } });
    fireEvent.change(screen.getByLabelText('Edit Intake Description'), {
      target: { value: 'Filled in printer repair notes later' },
    });
    fireEvent.change(screen.getByLabelText('Edit Date Started'), { target: { value: '2026-12-14' } });
    fireEvent.change(screen.getByLabelText('Edit Time Finished'), { target: { value: '09:45:30' } });

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Save' }));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(
        't-past-1',
        expect.objectContaining({
          mode: 'REM',
          assigned_tech_id: 'u-it-2',
          description: 'Filled in printer repair notes later',
          date_started: '2026-12-14',
          time_finished: '09:45:30',
        })
      );
    });
  });
});
