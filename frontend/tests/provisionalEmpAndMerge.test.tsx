// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react';
import { AddEmployeeModal } from '../src/features/team/components/AddEmployeeModal';
import { TeamAdministrationView } from '../src/features/team/TeamAdministrationView';
import { SharedCalendarView } from '../src/features/calendar/SharedCalendarView';
import { useAppStore } from '../src/store/useAppStore';
import { adminApi, calendarApi, directoryApi } from '../src/api/client';
import { getManilaDateIso } from '../src/utils/manilaDate';

vi.mock('../src/api/client', async () => {
  const actual = await vi.importActual<typeof import('../src/api/client')>('../src/api/client');
  return {
    ...actual,
    adminApi: {
      ...actual.adminApi,
      getDictionaries: vi.fn(),
      getUsers: vi.fn().mockResolvedValue([]),
      getEmployees: vi.fn().mockResolvedValue([]),
      createEmployee: vi.fn().mockResolvedValue({
        id: 'emp-new-1',
        employee_id: '1042',
        full_name: 'Bautista, Elena R.',
        email: null,
        company_id: 'comp-1',
        location_id: 'loc-1',
        department_id: 'dept-1',
        is_active: true,
      }),
      promoteRequester: vi.fn(),
    },
    directoryApi: {
      ...actual.directoryApi,
      getIncompleteSummary: vi.fn().mockResolvedValue({
        missing_email_employees: 0,
        missing_email_requesters: 0,
        unlinked_tickets: 3,
        unpromoted_nonemployees: 1,
      }),
      listIncompleteEmails: vi.fn().mockResolvedValue([]),
      listRequesters: vi.fn().mockResolvedValue([
        {
          id: 'req-1',
          requester_type: 'nonemployee',
          external_ref: 'NE-0010',
          full_name: 'Doe, John',
          email: null,
          company_id: 'comp-1',
          location_id: 'loc-1',
          department_id: 'dept-1',
          is_active: true,
          is_id_pending: true,
        },
      ]),
      duplicateCheck: vi.fn().mockResolvedValue([
        {
          kind: 'nonemployee',
          record_id: 'req-1',
          requester_id: 'req-1',
          identifier: 'NE-0010',
          full_name: 'Doe, John',
          company_name: 'Five Star Bus',
          location_name: 'Pasay Terminal',
          department_name: 'Operations',
          match_reason: 'Partial / single-name match (Same Hub & Dept)',
          score: 90,
          is_id_pending: true,
        },
      ]),
      autoCreateUnlinked: vi.fn().mockResolvedValue({
        created_requesters: 2,
        linked_to_existing: 0,
        linked_tickets: 3,
        skipped_placeholders: 0,
        skipped_ambiguous: 0,
        duplicate_candidates_found: 1,
      }),
      listDuplicateCandidates: vi.fn().mockResolvedValue([
        {
          source: {
            requester_id: 'req-2',
            requester_type: 'nonemployee',
            identifier: 'NE-0011',
            full_name: 'John',
            email: null,
            company_id: 'comp-1',
            location_id: 'loc-1',
            department_id: 'dept-1',
            company_name: 'Five Star Bus',
            location_name: 'Pasay Terminal',
            department_name: 'Operations',
            is_id_pending: true,
            ticket_count: 1,
          },
          target: {
            requester_id: 'req-1',
            requester_type: 'nonemployee',
            identifier: 'NE-0010',
            full_name: 'Doe, John',
            email: null,
            company_id: 'comp-1',
            location_id: 'loc-1',
            department_id: 'dept-1',
            company_name: 'Five Star Bus',
            location_name: 'Pasay Terminal',
            department_name: 'Operations',
            is_id_pending: true,
            ticket_count: 3,
          },
          reason: 'Partial / single-name match (Same Hub & Dept)',
          score: 90,
          can_swap: true,
        },
      ]),
      mergeRequesters: vi.fn().mockResolvedValue({
        target: {
          id: 'req-1',
          requester_type: 'nonemployee',
          external_ref: 'NE-0010',
          full_name: 'Doe, John',
          email: null,
          company_id: 'comp-1',
          location_id: 'loc-1',
          department_id: 'dept-1',
          is_active: true,
          is_id_pending: true,
        },
        merged_tickets: 1,
        merged_assets: 0,
        merged_delegations: 0,
        merged_past_jobs: 0,
      }),
      listMergeLogs: vi.fn().mockResolvedValue([
        {
          id: 'log-1',
          source_requester_id: 'req-9',
          source_identifier: 'NE-0005',
          source_full_name: 'Legacy Dup, Maria',
          target_requester_id: 'req-1',
          target_identifier: '1042',
          target_full_name: 'Santos, Maria',
          merged_tickets: 4,
          merged_assets: 1,
          merged_delegations: 0,
          merged_past_jobs: 0,
          email_recovered: true,
          merged_by_id: 'sup-1',
          merged_by_name: 'Maria Supervisor',
          created_at: '2026-12-17T08:30:00Z',
        },
      ]),
    },
    accountRequestsApi: {
      ...actual.accountRequestsApi,
      list: vi.fn().mockResolvedValue([]),
    },
    employeeRequestsApi: {
      ...actual.employeeRequestsApi,
      list: vi.fn().mockResolvedValue([]),
      create: vi.fn(),
    },
    calendarApi: {
      ...actual.calendarApi,
      getCalendar: vi.fn().mockResolvedValue({
        schedules: [],
        assignments: [
          {
            ticket_id: 'tkt-unsched-1',
            ticket_code: 'T-2612-8801',
            status: 'PROG',
            scheduled_date: null,
            assignee_id: 'tech-1',
            assignee_name: 'Carlos Tech',
            location_id: 'loc-1',
            location_name: 'Bagac Branch',
            requestor_name: 'Doe, John',
            task_code: 'PRN-TS',
            mode: 'SITE',
            pending_reschedule: null,
          },
        ],
        staff: [],
        undated_count: 1,
      }),
      listRescheduleRequests: vi.fn().mockResolvedValue([]),
      rescheduleAssignment: vi.fn().mockResolvedValue({
        mode: 'applied',
        ticket_id: 'tkt-unsched-1',
        scheduled_date: '2026-12-20',
        request: null,
      }),
    },
  };
});

const dictionaries = {
  companies: [{ id: 'comp-1', code: 'FSB', name: 'Five Star Bus' }],
  locations: [{ id: 'loc-1', code: 'PSY', name: 'Pasay Terminal' }],
  departments: [{ id: 'dept-1', code: 'OPS', name: 'Operations' }],
  tasks: [],
  location_departments: [{ location_id: 'loc-1', department_id: 'dept-1' }],
};

describe('Provisional Employees, Legacy Scan & Duplicate Merge', () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(adminApi.getDictionaries).mockResolvedValue(dictionaries);
    useAppStore.setState({
      currentUser: {
        id: 'sup-1',
        username: 'sup',
        email: 'sup@fivestarbus.com',
        full_name: 'Supervisor One',
        role: 'supervisor',
        is_active: true,
      } as any,
      serverDictionaries: dictionaries,
      nonEmployeesList: [],
    });
  });

  it('allows pending-ID employee creation and shows duplicate-name warning', async () => {
    const onSubmit = vi.fn().mockResolvedValue(true);

    render(
      <AddEmployeeModal
        isOpen
        onClose={vi.fn()}
        onSubmit={onSubmit}
      />
    );

    const checkbox = screen.getByLabelText(/ID not declared yet/i);
    fireEvent.click(checkbox);

    const idInput = screen.getByPlaceholderText(/provisional NE-xxxx ID/i) as HTMLInputElement;
    expect(idInput.disabled).toBe(true);

    const nameInput = screen.getByPlaceholderText(/Bautista, Elena R\./i);
    fireEvent.change(nameInput, { target: { value: 'John' } });

    await waitFor(() => {
      expect(directoryApi.duplicateCheck).toHaveBeenCalledWith(
        expect.objectContaining({ full_name: 'John' })
      );
      expect(screen.getByText(/Possible existing profile found/i)).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /Save Profile/i }));
    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({
          employee_id: null,
          is_id_pending: true,
          full_name: 'John',
        })
      );
    });
  });

  it('renders Pending HR ID badge and supports Auto-Create + 1-Click Merge for Supervisors', async () => {
    render(<TeamAdministrationView />);

    const neTab = await screen.findByRole('button', { name: /Non-Employees \(NE\)/i });
    fireEvent.click(neTab);

    expect(await screen.findByText('Pending HR ID')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Auto-Create Unlinked/i })).toBeTruthy();
    const reviewBtn = screen.getByRole('button', { name: /Review Duplicates \(1\)/i });
    fireEvent.click(reviewBtn);

    expect(await screen.findByText(/Review & Merge Possible Duplicates/i)).toBeTruthy();

    // Check Merge History tab shows past merges (including backfilled historical merges)
    fireEvent.click(screen.getByRole('button', { name: /Merge History \(1\)/i }));
    expect(await screen.findByText('Legacy Dup, Maria')).toBeTruthy();
    expect(screen.getByText('Santos, Maria')).toBeTruthy();
    expect(screen.getByText('4 ticket(s)')).toBeTruthy();
    expect(screen.getByText('Email recovered')).toBeTruthy();

    // Switch back to Pending Review and perform 1-Click Merge
    fireEvent.click(screen.getByRole('button', { name: /Pending Review \(1\)/i }));
    const mergeBtn = await screen.findByRole('button', { name: /1-Click Merge/i });
    fireEvent.click(mergeBtn);

    await waitFor(() => {
      expect(directoryApi.mergeRequesters).toHaveBeenCalledWith({
        source_requester_id: 'req-2',
        target_requester_id: 'req-1',
      });
    });
  });

  it('shows Needs Visit Date card in SharedCalendarView and lets assigned tech set initial visit date', async () => {
    useAppStore.setState({
      currentUser: {
        id: 'tech-1',
        username: 'tech1',
        email: 'tech1@fivestarbus.com',
        full_name: 'Carlos Tech',
        role: 'it',
        is_active: true,
      } as any,
    });

    render(<SharedCalendarView />);

    expect(await screen.findByText(/Needs Visit Date \(1\)/i)).toBeTruthy();
    const setDateBtn = screen.getByRole('button', { name: 'Set Date' });
    fireEvent.click(setDateBtn);

    expect(await screen.findByText(/Set Planned Visit Date — T-2612-8801/i)).toBeTruthy();
    const dateInput = screen.getByLabelText('Proposed date') as HTMLInputElement;
    fireEvent.change(dateInput, { target: { value: '2026-12-20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Set Visit Date' }));

    await waitFor(() => {
      expect(calendarApi.rescheduleAssignment).toHaveBeenCalledWith('tkt-unsched-1', {
        proposed_date: '2026-12-20',
        reason: null,
      });
    });

    // Clicking '+' on a calendar day also lets user pick from existing unscheduled tickets
    const plusBtns = screen.getAllByRole('button', { name: /Schedule visit on/i });
    fireEvent.click(plusBtns[0]);
    expect(await screen.findByText(/Schedule Existing Ticket \(1\)/i)).toBeTruthy();
    const modal = screen.getByRole('dialog');
    fireEvent.click(within(modal).getByText(/Doe, John/i));
    const schedBtn = within(modal).getByRole('button', { name: /Schedule Ticket \(/i });
    fireEvent.click(schedBtn);

    await waitFor(() => {
      expect(calendarApi.rescheduleAssignment).toHaveBeenCalledTimes(2);
    });
  });

  it('lets ticket owner and supervisor reschedule an already-scheduled ticket via + day modal', async () => {
    const scheduledDay = getManilaDateIso(2);
    const targetDay = getManilaDateIso(5);
    vi.mocked(calendarApi.getCalendar).mockResolvedValueOnce({
      date_from: '2026-12-01',
      date_to: '2026-12-31',
      staff: [],
      schedules: [],
      assignments: [
        {
          ticket_id: 'tkt-sched-1',
          ticket_code: 'T-2612-8802',
          task_code: 'NET-CFG',
          task_name: 'Network Setup',
          mode: 'SITE',
          status: 'PROG',
          location_name: 'Cubao Hub',
          requestor_name: 'Santos, Ana',
          assignee_id: 'tech-1',
          assignee_name: 'Carlos Tech',
          assignee_staff_title: 'IT Support',
          assignee_availability_status: 'available',
          scheduled_date: scheduledDay,
        },
        {
          ticket_id: 'tkt-other-1',
          ticket_code: 'T-2612-8803',
          task_code: 'PRN-TS',
          task_name: 'Printer Check',
          mode: 'SITE',
          status: 'PROG',
          location_name: 'Pasay Hub',
          requestor_name: 'Other Person',
          assignee_id: 'tech-2',
          assignee_name: 'Other Tech',
          assignee_staff_title: 'IT Support',
          assignee_availability_status: 'available',
          scheduled_date: scheduledDay,
        },
      ],
    } as any);

    useAppStore.setState({
      currentUser: {
        id: 'tech-1',
        username: 'tech1',
        email: 'tech1@fivestarbus.com',
        full_name: 'Carlos Tech',
        role: 'it',
        is_active: true,
      } as any,
    });

    render(<SharedCalendarView />);
    const plusBtns = await screen.findAllByRole('button', { name: /Schedule visit on/i });
    const targetPlus =
      plusBtns.find((b) => b.getAttribute('aria-label')?.endsWith(targetDay)) || plusBtns[plusBtns.length - 1];
    fireEvent.click(targetPlus);

    const modal = await screen.findByRole('dialog');
    // Tech owner sees only their own scheduled ticket (T-2612-8802), NOT tech-2's ticket (T-2612-8803)
    expect(within(modal).getByText('T-2612-8802')).toBeTruthy();
    expect(within(modal).queryByText('T-2612-8803')).toBeNull();
    fireEvent.click(within(modal).getByRole('button', { name: /Scheduled \(1\)/i }));
    fireEvent.click(within(modal).getByText(/Santos, Ana/i));
    fireEvent.change(within(modal).getByLabelText(/Reschedule Reason/i), {
      target: { value: 'Client requested afternoon shift' },
    });
    fireEvent.click(within(modal).getByRole('button', { name: /Reschedule Ticket \(/i }));

    await waitFor(() => {
      expect(calendarApi.rescheduleAssignment).toHaveBeenCalledWith('tkt-sched-1', {
        proposed_date: expect.any(String),
        reason: 'Client requested afternoon shift',
      });
    });
  });

  it('excludes supervisors from ScheduleVisitModal assignable workers while keeping IT, intern, and admin', async () => {
    const { ScheduleVisitModal } = await import(
      '../src/features/calendar/components/ScheduleVisitModal'
    );
    render(
      <ScheduleVisitModal
        isOpen
        editingSchedule={null}
        initialDate="2026-12-20"
        staffList={[
          {
            id: 'sup-1',
            full_name: 'Maria Supervisor',
            role: 'supervisor',
            staff_title: 'IT Supervisor',
            location_id: null,
            availability_status: 'available',
            availability_note: null,
            availability_updated_at: null,
            availability_updated_by_id: null,
            availability_updated_by_name: null,
          },
          {
            id: 'tech-1',
            full_name: 'Carlos Tech',
            role: 'it',
            staff_title: 'Senior IT',
            location_id: null,
            availability_status: 'available',
            availability_note: null,
            availability_updated_at: null,
            availability_updated_by_id: null,
            availability_updated_by_name: null,
          },
          {
            id: 'intern-1',
            full_name: 'Pat Intern',
            role: 'intern',
            staff_title: 'IT Intern',
            location_id: null,
            availability_status: 'available',
            availability_note: null,
            availability_updated_at: null,
            availability_updated_by_id: null,
            availability_updated_by_name: null,
          },
          {
            id: 'admin-1',
            full_name: 'Alex Admin',
            role: 'admin',
            staff_title: 'IT Admin',
            location_id: null,
            availability_status: 'available',
            availability_note: null,
            availability_updated_at: null,
            availability_updated_by_id: null,
            availability_updated_by_name: null,
          },
        ]}
        isLead
        unscheduledTickets={[]}
        onClose={vi.fn()}
        onCreate={vi.fn().mockResolvedValue(true)}
        onUpdate={vi.fn().mockResolvedValue(true)}
      />
    );

    const techSelect = screen.getByLabelText('Assigned Technician *') as HTMLSelectElement;
    const optionTexts = Array.from(techSelect.options).map((o) => o.text);
    expect(optionTexts.some((t) => t.includes('Maria Supervisor'))).toBe(false);
    expect(optionTexts.some((t) => t.includes('Carlos Tech'))).toBe(true);
    expect(optionTexts.some((t) => t.includes('Pat Intern'))).toBe(true);
    expect(optionTexts.some((t) => t.includes('Alex Admin'))).toBe(true);
  });

  it('strips is_id_pending when directly registering a verified employee profile', async () => {
    render(<TeamAdministrationView />);

    const addBtn = await screen.findByRole('button', { name: /Add Employee/i });
    fireEvent.click(addBtn);

    fireEvent.change(screen.getByPlaceholderText('e.g. 1042'), { target: { value: '1042' } });
    fireEvent.change(screen.getByPlaceholderText(/Bautista, Elena R\./i), {
      target: { value: 'Elena R. Bautista' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save Profile/i }));

    await waitFor(() => {
      expect(adminApi.createEmployee).toHaveBeenCalledTimes(1);
    });
    const calledPayload = vi.mocked(adminApi.createEmployee).mock.calls[0][0] as Record<
      string,
      unknown
    >;
    expect(calledPayload).not.toHaveProperty('is_id_pending');
    expect(calledPayload).toMatchObject({
      employee_id: '1042',
      full_name: 'Bautista, Elena R.',
    });
  });
});
