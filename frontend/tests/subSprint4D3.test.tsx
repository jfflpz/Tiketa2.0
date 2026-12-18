// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { SharedCalendarView } from '../src/features/calendar/SharedCalendarView';
import { Sidebar } from '../src/components/layout/Sidebar';
import { useAppStore } from '../src/store/useAppStore';
import { calendarApi, ticketsApi } from '../src/api/client';
import type { CalendarResponse, RescheduleRequestItem } from '../src/types/calendar';
import { getManilaDateIso } from '../src/utils/manilaDate';

vi.mock('../src/api/client', async () => {
  const actual = await vi.importActual<typeof import('../src/api/client')>('../src/api/client');
  return {
    ...actual,
    calendarApi: {
      getCalendar: vi.fn(),
      rescheduleAssignment: vi.fn(),
      listRescheduleRequests: vi.fn(),
      decideRescheduleRequest: vi.fn(),
      createBranchSchedule: vi.fn(),
      updateBranchSchedule: vi.fn(),
      deleteBranchSchedule: vi.fn(),
    },
    ticketsApi: {
      ...actual.ticketsApi,
      getTicket: vi.fn().mockRejectedValue(new Error('not mocked')),
    },
  };
});

const techUser = {
  id: 'tech-1',
  name: 'Nathaniel D. Esguerra',
  username: 'nathaniel',
  email: 'nathaniel@fivestar.com.ph',
  role: 'it' as const,
  title: 'IT Support',
  avatar: 'NE',
};

const supervisorUser = {
  id: 'sup-1',
  name: 'Maria Supervisor',
  username: 'maria',
  email: 'maria@fivestar.com.ph',
  role: 'supervisor' as const,
  title: 'Supervisor',
  avatar: 'MS',
};

const internUser = {
  id: 'intern-1',
  name: 'Alex Intern',
  username: 'alex',
  email: 'alex@fivestar.com.ph',
  role: 'intern' as const,
  title: 'Intern',
  avatar: 'AI',
};

const sampleCalendar: CalendarResponse = {
  date_from: '2026-12-03',
  date_to: '2026-12-09',
  undated_count: 2,
  assignments: [
    {
      ticket_id: 'tkt-1',
      ticket_code: 'T-2612-0001',
      status: 'PROG',
      scheduled_date: '2026-12-03',
      assignee_id: 'tech-1',
      assignee_name: 'Nathaniel D. Esguerra',
      assignee_staff_title: 'Senior IT Analyst',
      assignee_availability_status: 'busy',
      location_id: 'loc-1',
      location_name: 'Pasay Terminal',
      pending_reschedule_id: null,
      pending_proposed_date: null,
    },
    {
      ticket_id: 'tkt-2',
      ticket_code: 'T-2612-0002',
      status: 'OPEN',
      scheduled_date: '2026-12-04',
      assignee_id: 'tech-2',
      assignee_name: 'Juan Dela Cruz',
      assignee_staff_title: 'Junior IT Analyst',
      assignee_availability_status: 'available',
      location_id: 'loc-2',
      location_name: 'Cubao Terminal',
      pending_reschedule_id: 'req-1',
      pending_proposed_date: '2026-12-06',
    },
  ],
  staff: [
    {
      id: 'tech-1',
      full_name: 'Nathaniel D. Esguerra',
      role: 'it',
      staff_title: 'Senior IT Analyst',
      location_id: 'loc-1',
      availability_status: 'busy',
      availability_note: 'On dispatch',
      availability_updated_at: null,
      availability_updated_by_id: null,
      availability_updated_by_name: null,
    },
  ],
};

const sampleRequests: RescheduleRequestItem[] = [
  {
    id: 'req-1',
    ticket_id: 'tkt-2',
    ticket_code: 'T-2612-0002',
    requester_id: 'tech-2',
    requester_name: 'Juan Dela Cruz',
    assignee_id: 'tech-2',
    assignee_name: 'Juan Dela Cruz',
    original_date: '2026-12-04',
    proposed_date: '2026-12-06',
    reason: 'Waiting on replacement parts',
    status: 'pending',
    decision_by_id: null,
    decision_by_name: null,
    decision_at: null,
    decision_note: null,
    created_at: '2026-12-03T02:00:00Z',
  },
];

describe('Sub-sprint 4 F-D3: Shared Calendar & Approved Rescheduling', () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(calendarApi.getCalendar).mockResolvedValue(sampleCalendar);
    vi.mocked(calendarApi.listRescheduleRequests).mockResolvedValue(sampleRequests);
    useAppStore.setState({
      currentUser: techUser,
      activeView: 'calendar',
      calendarData: null,
      rescheduleRequests: [],
      includeUndatedCalendar: false,
      toasts: [],
    });
  });

  it('1. Sidebar shows Shared Calendar and Month cells show clean technician avatars that open full details on click', async () => {
    useAppStore.setState({ currentUser: internUser });
    render(<Sidebar />);
    expect(screen.getAllByText('Shared Calendar').length).toBeGreaterThan(0);
    cleanup();

    render(<SharedCalendarView />);
    const nathanielAvatarBtn = await screen.findByRole('button', {
      name: /Nathaniel D\. Esguerra — Pasay Terminal/i,
    });
    const juanAvatarBtn = await screen.findByRole('button', {
      name: /Juan Dela Cruz — Cubao Terminal/i,
    });

    // Clean Month grid: no ticket code clutter and no unscheduled UI feature
    expect(screen.queryByText('T-2612-0001')).toBeNull();
    expect(screen.queryByText(/active assigned ticket\(s\) have no scheduled date yet/i)).toBeNull();
    expect(screen.queryByRole('button', { name: /Unscheduled/i })).toBeNull();

    // Clicking Nathaniel's avatar opens detail modal
    fireEvent.click(nathanielAvatarBtn);
    await waitFor(() => expect(screen.getByText(/T-2612-0001/)).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Close detail modal' }));

    // Clicking Juan's avatar shows pending reschedule move inside detail modal
    fireEvent.click(juanAvatarBtn);
    await waitFor(() => expect(screen.getByText(/Pending move.*2026-12-06/)).toBeTruthy());
  });

  it('2. Only the assigned owner sees Request Reschedule in the detail modal and can submit a pending request', async () => {
    vi.mocked(calendarApi.rescheduleAssignment).mockResolvedValueOnce({
      mode: 'pending',
      ticket_id: 'tkt-1',
      scheduled_date: '2026-12-03',
      request: {
        ...sampleRequests[0],
        id: 'req-new',
        ticket_id: 'tkt-1',
        ticket_code: 'T-2612-0001',
        proposed_date: '2026-12-05',
      },
    });

    render(<SharedCalendarView />);

    // Juan's ticket is not owned by tech-1 -> no Request Reschedule button
    const juanBtn = await screen.findByRole('button', {
      name: /Juan Dela Cruz — Cubao Terminal/i,
    });
    fireEvent.click(juanBtn);
    await waitFor(() => expect(screen.getByRole('dialog', { name: /Scheduled technician work details/i })).toBeTruthy());
    expect(screen.queryByRole('button', { name: 'Request Reschedule' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Close detail modal' }));

    const futureDate1 = getManilaDateIso(5);
    // Nathaniel owns tkt-1 -> Request Reschedule button appears inside detail modal
    const nathanielBtn = screen.getByRole('button', {
      name: /Nathaniel D\. Esguerra — Pasay Terminal/i,
    });
    fireEvent.click(nathanielBtn);

    const reqBtn = await screen.findByRole('button', { name: 'Request Reschedule' });
    fireEvent.click(reqBtn);

    const dateInput = screen.getByLabelText('Proposed date');
    fireEvent.change(dateInput, { target: { value: futureDate1 } });
    fireEvent.change(screen.getByPlaceholderText(/Waiting on parts/i), {
      target: { value: 'Parts delayed' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Submit Request' }));

    await waitFor(() => {
      expect(calendarApi.rescheduleAssignment).toHaveBeenCalledWith('tkt-1', {
        proposed_date: futureDate1,
        reason: 'Parts delayed',
      });
    });
  });

  it('3. Supervisor can approve pending reschedule request and 409 conflict refreshes state', async () => {
    useAppStore.setState({ currentUser: supervisorUser });
    vi.mocked(calendarApi.decideRescheduleRequest).mockResolvedValueOnce({
      ...sampleRequests[0],
      status: 'approved',
      decision_by_id: 'sup-1',
      decision_by_name: 'Maria Supervisor',
    });

    render(<SharedCalendarView />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Approve' })).toBeTruthy());

    // Supervisor can directly reschedule active tickets in detail modal -> Reschedule button shown
    const natBtn = await screen.findByRole('button', {
      name: /Nathaniel D\. Esguerra — Pasay Terminal/i,
    });
    fireEvent.click(natBtn);
    expect(await screen.findByRole('button', { name: 'Reschedule' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close detail modal' }));

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));

    await waitFor(() => {
      expect(calendarApi.decideRescheduleRequest).toHaveBeenCalledWith('req-1', {
        decision: 'approve',
        note: null,
      });
    });

    // Simulate 409 stale conflict on store action
    vi.mocked(calendarApi.decideRescheduleRequest).mockRejectedValueOnce({
      response: {
        status: 409,
        data: { detail: 'Ticket schedule changed since reschedule request was submitted' },
      },
    });
    const ok = await useAppStore
      .getState()
      .decideRescheduleRequestApi('req-1', { decision: 'approve' });
    expect(ok).toBe(false);
    expect(useAppStore.getState().toasts.some((t) => t.title === 'Decision Failed')).toBe(true);
  });

  it('4. Month/Year picker switches period and detailed Schedule Visit modal creates linked workbench ticket', async () => {
    useAppStore.setState({
      currentUser: supervisorUser,
      serverDictionaries: {
        companies: [{ id: 'comp-1', code: 'FSB', name: 'Five Star Bus' }],
        locations: [{ id: 'loc-1', code: 'PSY', name: 'Pasay Terminal' }],
        departments: [{ id: 'dept-1', code: 'OPS', name: 'Operations' }],
        location_departments: [{ location_id: 'loc-1', department_id: 'dept-1' }],
        tasks: [{ id: 'task-1', code: 'PC-PMS', name: 'Preventive Maintenance' }],
      },
    });
    const futureSchedDate = getManilaDateIso(6);
    vi.mocked(calendarApi.createBranchSchedule).mockResolvedValueOnce({
      id: 'sched-1',
      technician_id: 'tech-1',
      technician_name: 'Nathaniel D. Esguerra',
      technician_availability_status: 'busy',
      location_id: 'loc-1',
      location_name: 'Pasay Terminal',
      scheduled_date: futureSchedDate,
      visit_type: 'PMS',
      notes: 'Inspect Booth 2 POS printer and UPS battery',
      status: 'scheduled',
      ticket_id: 'tkt-new-1',
      ticket_code: 'T-2612-0099',
      task_code: 'PC-PMS',
      task_name: 'Preventive Maintenance',
      mode: 'SITE',
      created_by_id: 'sup-1',
      created_by_name: 'Maria Supervisor',
      created_at: '2026-12-11T00:00:00Z',
    });

    render(<SharedCalendarView />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Choose month and year' })).toBeTruthy());

    // Open Month/Year picker and switch to January
    fireEvent.click(screen.getByRole('button', { name: 'Choose month and year' }));
    expect(screen.getByRole('dialog', { name: 'Select month and year' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Jan' }));
    await waitFor(() =>
      expect(calendarApi.getCalendar).toHaveBeenCalledWith(
        expect.objectContaining({ date_from: '2026-01-01', date_to: '2026-01-31' })
      )
    );

    // Open detailed Schedule Visit modal
    fireEvent.click(screen.getByRole('button', { name: 'Schedule Visit' }));
    fireEvent.change(screen.getByLabelText('Scheduled Date *'), {
      target: { value: futureSchedDate },
    });
    fireEvent.click(screen.getByRole('button', { name: 'PMS' }));
    fireEvent.change(screen.getByLabelText(/Detailed Reason for Site Visit/i), {
      target: { value: 'Inspect Booth 2 POS printer and UPS battery' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Schedule & Create Ticket' }));

    await waitFor(() => {
      expect(calendarApi.createBranchSchedule).toHaveBeenCalledWith(
        expect.objectContaining({
          technician_id: 'tech-1',
          location_id: 'loc-1',
          scheduled_date: futureSchedDate,
          visit_type: 'PMS',
          task_code: 'PC-PMS',
          mode: 'SITE',
          description: 'Inspect Booth 2 POS printer and UPS battery',
          create_ticket: true,
        })
      );
    });
  });

  it('5. Completed (CLSD) ticket history avatar opens detail modal with full diagnosis & resolution summary', async () => {
    const historyCalendar: CalendarResponse = {
      ...sampleCalendar,
      assignments: [
        ...sampleCalendar.assignments,
        {
          ticket_id: 'tkt-closed',
          ticket_code: 'T-2612-0050',
          status: 'CLSD',
          scheduled_date: '2026-12-08',
          assignee_id: 'tech-1',
          assignee_name: 'Nathaniel D. Esguerra',
          assignee_staff_title: 'Senior IT Analyst',
          assignee_availability_status: 'busy',
          location_id: 'loc-1',
          location_name: 'Pasay Terminal',
          task_code: 'PRN-TS',
          task_name: 'Printer Troubleshoot',
          mode: 'SITE',
          date_started: '2026-12-08',
          date_finished: '2026-12-08',
          duration: 1.5,
          pending_reschedule_id: null,
          pending_proposed_date: null,
        },
      ],
    };
    vi.mocked(calendarApi.getCalendar).mockResolvedValue(historyCalendar);
    vi.mocked(ticketsApi.getTicket).mockResolvedValueOnce({
      id: 'tkt-closed',
      ticket_code: 'T-2612-0050',
      company_id: 'comp-1',
      location_id: 'loc-1',
      department_id: 'dept-1',
      requester_name: 'Counter Lead',
      task_code: 'PRN-TS',
      description: 'Receipt printer stopped feeding thermal paper at Booth 4.',
      diagnosis: 'Cleaned thermal platen roller and replaced sensor cable.',
      resolution_notes: 'Tested 20 receipts successfully on-site.',
      mode: 'SITE',
      month: 'December 2026',
      date_started: '2026-12-08',
      date_finished: '2026-12-08',
      claimed_at: '2026-12-08T00:55:00Z',
      started_at: '2026-12-08T01:00:00Z',
      resolved_at: '2026-12-08T02:30:15Z',
      closed_at: '2026-12-08T02:35:45Z',
      time_started: '09:00',
      time_finished: '10:30',
      duration: 1.5,
      status: 'CLSD',
      assigned_tech_id: 'tech-1',
      user_confirmed_at: '2026-12-08T02:35:45Z',
      confirmed_by_name: 'Counter Lead',
      created_at: '2026-12-08T00:50:00Z',
    });

    render(<SharedCalendarView />);
    const closedAvatar = await screen.findByRole('button', {
      name: /Nathaniel D\. Esguerra — Pasay Terminal \(CLSD\)/i,
    });
    expect(closedAvatar.getAttribute('data-schedule-state')).toBe('done');
    expect(closedAvatar.innerHTML).toContain('grayscale');

    const missedAvatar = screen.getByRole('button', {
      name: /Juan Dela Cruz — Cubao Terminal \(OPEN\)/i,
    });
    expect(missedAvatar.getAttribute('data-schedule-state')).toBe('missed');
    expect(missedAvatar.innerHTML).toContain('ring-yellow-400');

    fireEvent.click(closedAvatar);

    await waitFor(() => {
      expect(screen.getByText(/Receipt printer stopped feeding thermal paper/i)).toBeTruthy();
      expect(screen.getByText(/Cleaned thermal platen roller/i)).toBeTruthy();
      expect(screen.getByText(/Tested 20 receipts successfully/i)).toBeTruthy();
      expect(screen.getByText(/Confirmed by:/i)).toBeTruthy();
      expect(screen.getByText('Date Claimed')).toBeTruthy();
      expect(screen.getByText('Dec 8, 2026')).toBeTruthy();
      expect(screen.getByText(/Dec 8, 2026, 09:00:00 AM/)).toBeTruthy();
      expect(screen.getByText(/Dec 8, 2026, 10:30:15 AM/)).toBeTruthy();
      expect(screen.getByText(/Dec 8, 2026, 10:35:45 AM/)).toBeTruthy();
    });
  });
});
