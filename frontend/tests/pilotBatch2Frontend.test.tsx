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

  it('edits Timestamps & Active Labor Duration directly from Section 3', async () => {
    const updateSpy = vi.spyOn(ticketsApi, 'updateServiceRecord').mockResolvedValue({});
    const ticket: Ticket = {
      id: 't-sec3-1',
      ticketCode: 'TKT-SEC3',
      company: 'Five Star Bus Co.',
      companyCode: 'FS',
      companyId: 'comp-1',
      department: 'N/A',
      departmentCode: 'N/A',
      departmentId: 'dept-na',
      requestor: 'Unspecified',
      task: 'Printer Troubleshooting',
      taskCode: 'PRN-TS',
      description: 'Quick fix',
      mode: 'SITE',
      month: 'December 2026',
      dateStarted: '2026-12-17',
      timeStarted: '10:49:00',
      dateFinished: '2026-12-17',
      timeFinished: '10:49:25',
      duration: 25 / 3600,
      activeLaborSeconds: 25,
      activeMinutes: 25 / 60,
      elapsedMinutes: 25 / 60,
      status: 'CLSD',
      location: 'Pasay',
      locationCode: 'PSY',
      locationId: 'loc-psy',
      workedBy: 'Supervisor One',
      workedById: 'u-sup-1',
      assigned_tech_id: 'u-sup-1',
      priority: 'Low',
      createdAt: '2026-12-17T02:49:00Z',
    };

    const { rerender } = render(
      <JobLogDrawerRecordForm
        ticket={ticket}
        isAdmin={true}
        itTeamMembers={[]}
        onAssignTicket={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Edit Times' }));

    // Setting Finish before Start shows an inline warning and disables Save
    fireEvent.change(screen.getByLabelText('Edit Time Finished'), { target: { value: '00:00:00' } });
    expect(screen.getByRole('alert').textContent).toContain('check AM/PM');
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);

    // Setting a future Date Finished shows an inline warning and disables Save
    fireEvent.change(screen.getByLabelText('Edit Date Finished'), { target: { value: '2029-12-16' } });
    expect(screen.getByRole('alert').textContent).toContain('future');
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(screen.getByLabelText('Edit Date Finished'), { target: { value: '2026-12-17' } });
    fireEvent.change(screen.getByLabelText('Edit Time Finished'), { target: { value: '11:05:00' } });

    // Auto-calculates Active Labor Time from Date/Time Started -> Date/Time Finished (16m 0s)
    expect((screen.getByLabelText('Edit Active Labor Hours') as HTMLInputElement).value).toBe('0');
    expect((screen.getByLabelText('Edit Active Labor Minutes') as HTMLInputElement).value).toBe('16');
    expect((screen.getByLabelText('Edit Active Labor Seconds') as HTMLInputElement).value).toBe('0');

    // Setting Active Labor Time > Total Elapsed Time shows an inline warning and disables Save
    fireEvent.change(screen.getByLabelText('Edit Active Labor Hours'), { target: { value: '1' } });
    expect(screen.getByRole('alert').textContent).toContain('exceed total elapsed time');
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Edit Active Labor Hours'), { target: { value: '0' } });

    // Simulating a 15s background queue poll (new object reference, same ticket.id) must NOT close edit mode
    rerender(
      <JobLogDrawerRecordForm
        ticket={{ ...ticket }}
        isAdmin={true}
        itTeamMembers={[]}
        onAssignTicket={vi.fn()}
      />
    );
    expect((screen.getByLabelText('Edit Time Finished') as HTMLInputElement).value).toBe('11:05:00');

    // Manual override after auto-calculation sends explicit active_labor_seconds
    fireEvent.change(screen.getByLabelText('Edit Active Labor Minutes'), { target: { value: '15' } });
    fireEvent.change(screen.getByLabelText('Edit Active Labor Seconds'), { target: { value: '30' } });

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Save' }));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith('t-sec3-1', {
        time_finished: '11:05:00',
        active_labor_seconds: 930,
      });
    });
  });

  it('locks CLSD and timestamp edits for IT role while allowing co-worker add (not remove) on active tickets', async () => {
    const updateSpy = vi.spyOn(ticketsApi, 'updateServiceRecord').mockResolvedValue({});
    const members: TeamMember[] = [
      {
        id: 'u-it-1',
        name: 'IT Tech One',
        username: 'it1',
        email: 'it1@fivestar.com',
        role: 'IT Specialist',
        systemRole: 'it',
        primaryLocation: 'Pasay',
        avatar: 'IT',
        department: 'IT',
        status: 'active',
        availabilityStatus: 'available',
        activeTickets: 1,
        ticketsClosed: 0,
        flameScore: 10,
        is_active: true,
      },
      {
        id: 'u-it-2',
        name: 'IT Tech Two',
        username: 'it2',
        email: 'it2@fivestar.com',
        role: 'IT Specialist',
        systemRole: 'it',
        primaryLocation: 'Pasay',
        avatar: 'T2',
        department: 'IT',
        status: 'active',
        availabilityStatus: 'available',
        activeTickets: 0,
        ticketsClosed: 0,
        flameScore: 10,
        is_active: true,
      },
    ];
    useAppStore.setState({
      currentUser: {
        id: 'u-it-1',
        name: 'IT Tech One',
        username: 'it1',
        email: 'it1@fivestar.com',
        role: 'it',
        title: 'IT Support',
        avatar: 'IT',
      },
    });

    const activeTicket: Ticket = {
      id: 't-active-it',
      ticketCode: 'TKT-ACT',
      company: 'Five Star Bus Co.',
      companyCode: 'FS',
      companyId: 'comp-1',
      department: 'N/A',
      departmentCode: 'N/A',
      departmentId: 'dept-na',
      requestor: 'Unspecified',
      task: 'Printer Troubleshooting',
      taskCode: 'PRN-TS',
      description: 'Active ticket',
      mode: 'SITE',
      month: 'December 2026',
      dateStarted: '2026-12-17',
      timeStarted: '10:00:00',
      status: 'PROG',
      location: 'Pasay',
      locationCode: 'PSY',
      locationId: 'loc-psy',
      workedBy: 'IT Tech One',
      workedById: 'u-it-1',
      assigned_tech_id: 'u-it-1',
      collaborator_ids: ['u-it-1'],
      priority: 'Low',
      createdAt: '2026-12-17T02:00:00Z',
    };

    const { rerender } = render(
      <JobLogDrawerRecordForm
        ticket={activeTicket}
        isAdmin={false}
        itTeamMembers={members}
        onAssignTicket={vi.fn()}
      />
    );

    // IT owner cannot see Edit Times on active ticket, CAN add co-worker
    expect(screen.queryByRole('button', { name: 'Edit Times' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Add Co-Worker'), { target: { value: 'u-it-2' } });
    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith('t-active-it', { collaborator_ids: ['u-it-2'] });
    });

    // Once co-worker is added, IT owner cannot remove them (no remove button)
    rerender(
      <JobLogDrawerRecordForm
        ticket={{ ...activeTicket, collaborator_ids: ['u-it-1', 'u-it-2'] }}
        isAdmin={false}
        itTeamMembers={members}
        onAssignTicket={vi.fn()}
      />
    );
    expect(screen.getByText('IT Tech Two')).toBeTruthy();
    expect(screen.queryByLabelText('Remove co-worker IT Tech Two')).toBeNull();

    // Closed (CLSD) ticket locks Edit Record, Edit Times, and Add Co-Worker for IT role
    rerender(
      <JobLogDrawerRecordForm
        ticket={{ ...activeTicket, status: 'CLSD' }}
        isAdmin={false}
        itTeamMembers={members}
        onAssignTicket={vi.fn()}
      />
    );
    expect(screen.queryByRole('button', { name: 'Edit Record' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit Times' })).toBeNull();
    expect(screen.queryByLabelText('Add Co-Worker')).toBeNull();
  });
});
