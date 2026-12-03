// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { SharedCalendarView } from '../src/features/calendar/SharedCalendarView';
import { Sidebar } from '../src/components/layout/Sidebar';
import { useAppStore } from '../src/store/useAppStore';
import { calendarApi } from '../src/api/client';
import type { CalendarResponse, RescheduleRequestItem } from '../src/types/calendar';

vi.mock('../src/api/client', async () => {
  const actual = await vi.importActual<typeof import('../src/api/client')>('../src/api/client');
  return {
    ...actual,
    calendarApi: {
      getCalendar: vi.fn(),
      rescheduleAssignment: vi.fn(),
      listRescheduleRequests: vi.fn(),
      decideRescheduleRequest: vi.fn(),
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

  it('1. Sidebar shows Shared Calendar for intern and SharedCalendarView renders assignments + undated notice', async () => {
    useAppStore.setState({ currentUser: internUser });
    render(<Sidebar />);
    expect(screen.getAllByText('Shared Calendar').length).toBeGreaterThan(0);
    cleanup();

    render(<SharedCalendarView />);
    await waitFor(() => {
      expect(screen.getByText('T-2612-0001')).toBeTruthy();
      expect(screen.getAllByText('T-2612-0002').length).toBeGreaterThan(0);
    });
    expect(screen.getByText(/active assigned ticket\(s\) have no scheduled date yet/i)).toBeTruthy();
    expect(screen.getByText('Pending move to 2026-12-06')).toBeTruthy();
  });

  it('2. Only the assigned owner sees Request Reschedule and can submit a pending request', async () => {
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
    await waitFor(() => expect(screen.getByText('T-2612-0001')).toBeTruthy());

    // Only 1 Request Reschedule button (for tech-1's own ticket tkt-1, not tech-2's tkt-2)
    const btns = screen.getAllByRole('button', { name: 'Request Reschedule' });
    expect(btns.length).toBe(1);

    fireEvent.click(btns[0]);
    const dateInput = screen.getByLabelText('Proposed date');
    fireEvent.change(dateInput, { target: { value: '2026-12-05' } });
    fireEvent.change(screen.getByPlaceholderText(/Waiting on parts/i), {
      target: { value: 'Parts delayed' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Submit Request' }));

    await waitFor(() => {
      expect(calendarApi.rescheduleAssignment).toHaveBeenCalledWith('tkt-1', {
        proposed_date: '2026-12-05',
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

    // Supervisor does not own tech-1 or tech-2's tickets -> no Move Schedule button
    expect(screen.queryByRole('button', { name: 'Move Schedule' })).toBeNull();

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
});
