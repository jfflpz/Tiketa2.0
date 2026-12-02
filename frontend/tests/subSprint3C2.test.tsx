import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { JobLogDrawerRecordForm } from '../src/components/tickets/drawer/JobLogDrawerRecordForm';
import { mapStaffTicket } from '../src/utils/mapStaffTicket';
import { ticketsApi, type StaffTicketResponse } from '../src/api/client';
import { useAppStore } from '../src/store/useAppStore';
import type { Ticket } from '../src/types/ticket';

const baseTicket: Ticket = {
  id: 't-c2-1',
  ticketCode: 'T-2612-0001',
  company: 'Five Star Bus',
  companyCode: 'FS',
  location: 'Pasay',
  locationCode: 'PSY',
  department: 'Operations',
  departmentCode: 'OPS',
  requestor: 'Maria Santos',
  taskCode: 'PRN-TS',
  task: 'Printer Troubleshooting',
  description: 'Thermal printer offline',
  mode: 'SITE',
  month: 'December 2026',
  dateStarted: '2026-12-02',
  timeStarted: '09:00:00',
  status: 'PROG',
  workedBy: 'Juan Dela Cruz',
  workedById: 'tech-1',
  assigned_tech_id: 'tech-1',
  priority: 'Medium',
  createdAt: '2026-12-02T09:00:00Z',
  isPaused: true,
  pausedAt: '2026-12-02T09:15:00Z',
  activeMinutes: 20,
  elapsedMinutes: 30,
};

describe('Sub-sprint 3 F-C2: Pause/Resume active labor', () => {
  beforeEach(() => {
    cleanup();
    vi.restoreAllMocks();
    useAppStore.setState({
      currentUser: {
        id: 'tech-1',
        name: 'Juan Dela Cruz',
        email: 'juan@fivestar.com.ph',
        username: 'jdelacruz',
        role: 'it',
        title: 'IT Support',
        avatar: 'JD',
      },
      tickets: [baseTicket],
    });
  });

  it('maps backend active_labor_minutes and elapsed_minutes in mapStaffTicket', () => {
    const raw: StaffTicketResponse = {
      id: 't-c2-1',
      ticket_code: 'T-2612-0001',
      status: 'PROG',
      created_at: '2026-12-02T09:00:00Z',
      company_id: 'c1',
      location_id: 'l1',
      department_id: 'd1',
      requester_name: 'Maria Santos',
      task_code: 'PRN-TS',
      description: 'Thermal printer offline',
      mode: 'SITE',
      month: 'December 2026',
      date_started: '2026-12-02',
      date_finished: null,
      time_started: '09:00:00',
      time_finished: null,
      duration: null,
      assigned_tech_id: 'tech-1',
      technician_name: 'Juan Dela Cruz',
      user_confirmed_at: null,
      is_paused: true,
      paused_at: '2026-12-02T09:15:00Z',
      active_labor_minutes: 20,
      elapsed_minutes: 30,
    };

    const mapped = mapStaffTicket(raw, null);
    expect(mapped.isPaused).toBe(true);
    expect(mapped.pausedAt).toBe('2026-12-02T09:15:00Z');
    expect(mapped.activeMinutes).toBe(20);
    expect(mapped.elapsedMinutes).toBe(30);
  });

  it('displays separate active vs elapsed time, guards double-click, and shows alert on failed pause', async () => {
    let resolveResume!: (v: StaffTicketResponse) => void;
    const resumeSpy = vi.spyOn(ticketsApi, 'resumeTicketWork').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveResume = resolve;
        })
    );

    render(
      <JobLogDrawerRecordForm
        ticket={baseTicket}
        isAdmin={false}
        itTeamMembers={[]}
        onAssignTicket={vi.fn()}
      />
    );

    expect(screen.getByTestId('labor-state-badge').textContent).toContain('Paused');
    expect(screen.getByTestId('active-labor-time').textContent).toBe('20 min');
    expect(screen.getByTestId('elapsed-labor-time').textContent).toBe('30 min');

    const resumeBtn = screen.getByRole('button', { name: /Resume Work/i });
    fireEvent.click(resumeBtn);
    fireEvent.click(resumeBtn);
    expect(resumeSpy).toHaveBeenCalledTimes(1);

    resolveResume({
      id: 't-c2-1',
      ticket_code: 'T-2612-0001',
      status: 'PROG',
      created_at: '2026-12-02T09:00:00Z',
      company_id: 'c1',
      location_id: 'l1',
      department_id: 'd1',
      requester_name: 'Maria Santos',
      task_code: 'PRN-TS',
      description: 'Thermal printer offline',
      mode: 'SITE',
      month: 'December 2026',
      date_started: '2026-12-02',
      date_finished: null,
      time_started: '09:00:00',
      time_finished: null,
      duration: null,
      assigned_tech_id: 'tech-1',
      technician_name: 'Juan Dela Cruz',
      user_confirmed_at: null,
      is_paused: false,
      paused_at: null,
      active_labor_minutes: 20,
      elapsed_minutes: 30,
    });

    await waitFor(() => {
      expect(useAppStore.getState().tickets[0].isPaused).toBe(false);
    });

    const pauseSpy = vi.spyOn(ticketsApi, 'pauseTicketWork').mockRejectedValueOnce(new Error('Network down'));
    useAppStore.setState({ tickets: [{ ...baseTicket, isPaused: false, pausedAt: undefined }] });

    render(
      <JobLogDrawerRecordForm
        ticket={{ ...baseTicket, isPaused: false, pausedAt: undefined }}
        isAdmin={false}
        itTeamMembers={[]}
        onAssignTicket={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Pause Work/i }));

    await screen.findByRole('alert');
    expect(pauseSpy).toHaveBeenCalledTimes(1);
  });
});
