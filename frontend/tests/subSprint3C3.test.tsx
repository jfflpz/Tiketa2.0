import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { EmployeeTicketDetails } from '../src/features/kiosk/components/EmployeeTicketDetails';
import { JobLogDrawer } from '../src/components/tickets/JobLogDrawer';
import { mapStaffTicket } from '../src/utils/mapStaffTicket';
import type { StaffTicketResponse } from '../src/api/client';
import { useAppStore } from '../src/store/useAppStore';
import type { Ticket } from '../src/types/ticket';

const baseTicket: Ticket = {
  id: 't-c3-1',
  ticketCode: 'T-2612-0002',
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
  status: 'RESL',
  workedBy: 'Juan Dela Cruz',
  workedById: 'tech-1',
  assigned_tech_id: 'tech-1',
  priority: 'Medium',
  createdAt: '2026-12-02T09:00:00Z',
  closureDeadlineAt: '2026-12-02T10:00:00Z',
};

describe('Sub-sprint 3 F-C3: Automatic 1-hour closure UI', () => {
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
      selectedTicketId: null,
      fetchTicketCommentsApi: vi.fn().mockResolvedValue(undefined),
    });
  });

  it('maps auto_close_at and closure_reason from backend TicketOut', () => {
    const raw: StaffTicketResponse = {
      id: 't-c3-1',
      ticket_code: 'T-2612-0002',
      status: 'CLSD',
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
      date_finished: '2026-12-02',
      time_started: '09:00:00',
      time_finished: '09:15:00',
      duration: 0.25,
      assigned_tech_id: 'tech-1',
      technician_name: 'Juan Dela Cruz',
      user_confirmed_at: null,
      auto_close_at: '2026-12-02T10:15:00Z',
      closure_reason: 'auto_closed',
    };

    const mapped = mapStaffTicket(raw, null);
    expect(mapped.closureDeadlineAt).toBe('2026-12-02T10:15:00Z');
    expect(mapped.closureReason).toBe('auto_closed');
  });

  it('shows deadline on RESL and distinguishes auto_closed from requester confirmation without false approval label', () => {
    const { rerender } = render(<EmployeeTicketDetails ticket={baseTicket} onBack={vi.fn()} />);
    expect(screen.getByText(/Auto-closes if unconfirmed at:/i)).toBeTruthy();

    rerender(
      <EmployeeTicketDetails
        ticket={{
          ...baseTicket,
          status: 'CLSD',
          closureReason: 'auto_closed',
          userConfirmedAt: undefined,
        }}
        onBack={vi.fn()}
      />
    );
    expect(screen.getByTestId('kiosk-closure-outcome').textContent).toContain('Auto-Closed (Deadline Elapsed)');
    expect(screen.queryByText(/Confirmed by Requester/i)).toBeNull();
  });

  it('shows legacy policy fallback in JobLogDrawer when RESL has no deadline and distinguishes requester confirmation', () => {
    useAppStore.setState({
      tickets: [{ ...baseTicket, closureDeadlineAt: undefined }],
      selectedTicketId: 't-c3-1',
    });

    const { rerender } = render(<JobLogDrawer />);
    expect(screen.getByTestId('closure-deadline-banner').textContent).toContain('Legacy verification policy');

    useAppStore.setState({
      tickets: [
        {
          ...baseTicket,
          status: 'CLSD',
          closureReason: 'requester_confirmed',
          userConfirmedAt: '2026-12-02T09:30:00Z',
        },
      ],
      selectedTicketId: 't-c3-1',
    });
    rerender(<JobLogDrawer />);
    expect(screen.getByTestId('closure-outcome-banner').textContent).toContain('Confirmed by Requester');
  });
});
