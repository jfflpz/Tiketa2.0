// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { TicketDelegationsPanel } from '../src/components/tickets/TicketDelegationsPanel';
import { EmployeeTicketsPanel } from '../src/features/kiosk/components/EmployeeTicketsPanel';
import { EmployeeTicketDetails } from '../src/features/kiosk/components/EmployeeTicketDetails';
import { ReassignRequesterPanel } from '../src/components/tickets/ReassignRequesterPanel';
import { mapStaffTicket } from '../src/utils/mapStaffTicket';
import { useAppStore } from '../src/store/useAppStore';
import {
  directoryApi,
  ticketsApi,
  type StaffTicketResponse,
  type TicketDelegationOut,
} from '../src/api/client';
import type { Ticket } from '../src/types/ticket';

vi.mock('../src/api/client', async () => {
  const actual = await vi.importActual<typeof import('../src/api/client')>('../src/api/client');
  return {
    ...actual,
    ticketsApi: {
      ...actual.ticketsApi,
      listDelegations: vi.fn(),
      grantDelegation: vi.fn(),
      revokeDelegation: vi.fn(),
      verifyAccess: vi.fn(),
      getComments: vi.fn().mockResolvedValue([]),
    },
  };
});

const baseTicket: Ticket = {
  id: 'ticket-e2-1',
  ticketCode: 'T-2612-2001',
  company: 'Five Star Bus',
  companyCode: 'FSB',
  mode: 'SITE',
  department: 'Operations',
  departmentCode: 'OPS',
  requestor: 'Maria Santos',
  employeeId: 'FS-1001',
  task: 'Printer Issue',
  taskCode: 'PRN-TS',
  description: 'Thermal printer offline at bay 2.',
  month: 'December 2026',
  dateStarted: '2026-12-09',
  timeStarted: '08:00:00',
  status: 'RESL',
  priority: 'Medium',
  location: 'Pasay Terminal',
  locationCode: 'PSY',
  createdAt: '2026-12-09T08:00:00Z',
};

const sampleDelegation: TicketDelegationOut = {
  id: 'del-1',
  ticket_id: 'ticket-e2-1',
  requester_id: 'req-1',
  delegate_employee_id: 'emp-uuid-2',
  delegate_employee_number: 'FS-1042',
  delegate_name: 'Juan Dela Cruz',
  can_track: true,
  can_confirm: true,
  expires_at: null,
  revoked_at: null,
  created_at: '2026-12-09T08:05:00Z',
};

describe('Sub-sprint 4 F-E2: Scoped Requester Tracking & Delegated Confirmation', () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({
      ticketDelegations: {},
      verifiedTicketCanClose: true,
      verifiedTicketCanReopen: true,
      employeeMatchToken: null,
      employeeProfile: null,
      toasts: [],
    });
  });

  it('1. mapStaffTicket maps confirmed_by_name, confirmed_by_employee_id, and confirmed_via_delegation_id', () => {
    const raw: StaffTicketResponse = {
      id: 'ticket-e2-1',
      ticket_code: 'T-2612-2001',
      company_id: 'comp-1',
      location_id: 'loc-1',
      department_id: 'dept-1',
      requester_name: 'Maria Santos',
      task_code: 'PRN-TS',
      description: 'Printer offline',
      mode: 'SITE',
      month: 'December 2026',
      date_started: '2026-12-09',
      date_finished: '2026-12-09',
      time_started: '08:00:00',
      time_finished: '09:00:00',
      duration: 1,
      status: 'CLSD',
      assigned_tech_id: 'tech-1',
      user_confirmed_at: '2026-12-09T09:15:00Z',
      closure_reason: 'requester_confirmed',
      confirmed_by_employee_id: 'emp-uuid-2',
      confirmed_by_name: 'Juan Dela Cruz',
      confirmed_via_delegation_id: 'del-1',
      created_at: '2026-12-09T08:00:00Z',
    };

    const mapped = mapStaffTicket(raw, null);
    expect(mapped.confirmedBy).toBe('Juan Dela Cruz');
    expect(mapped.confirmedByEmployeeId).toBe('emp-uuid-2');
    expect(mapped.confirmedViaDelegationId).toBe('del-1');
  });

  it('2. TicketDelegationsPanel lists, grants, and revokes delegations', async () => {
    vi.mocked(ticketsApi.listDelegations).mockResolvedValueOnce([]);
    vi.mocked(ticketsApi.grantDelegation).mockResolvedValueOnce(sampleDelegation);
    vi.mocked(ticketsApi.revokeDelegation).mockResolvedValueOnce({
      ...sampleDelegation,
      revoked_at: '2026-12-09T08:20:00Z',
    });

    render(<TicketDelegationsPanel ticketId="ticket-e2-1" canManage={true} />);

    await waitFor(() => {
      expect(screen.getByText(/No delegations configured/i)).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /Add Delegate/i }));
    fireEvent.change(screen.getByPlaceholderText('e.g. FS-1042'), {
      target: { value: 'FS-1042' },
    });
    fireEvent.click(screen.getByLabelText(/Can Confirm \/ Reopen Closure/i));
    fireEvent.click(screen.getByRole('button', { name: /Grant Delegation/i }));

    await waitFor(() => {
      expect(ticketsApi.grantDelegation).toHaveBeenCalledWith(
        'ticket-e2-1',
        {
          delegate_employee_number: 'FS-1042',
          can_track: true,
          can_confirm: true,
          expires_at: null,
        },
        null
      );
      expect(screen.getByText('Juan Dela Cruz')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /Revoke/i }));

    await waitFor(() => {
      expect(ticketsApi.revokeDelegation).toHaveBeenCalledWith('ticket-e2-1', 'del-1', null);
      expect(screen.getByText('Revoked')).toBeTruthy();
    });
  });

  it('3. EmployeeTicketsPanel badges delegated tickets separately from own tickets', () => {
    const ownTicket: Ticket = { ...baseTicket, id: 't-own', ticketCode: 'T-2612-2001', employeeId: 'FS-1042' };
    const delegatedTicket: Ticket = { ...baseTicket, id: 't-del', ticketCode: 'T-2612-2002', employeeId: 'FS-1001' };

    render(
      <EmployeeTicketsPanel
        tickets={[ownTicket, delegatedTicket]}
        currentEmployeeId="FS-1042"
        onSelectTicket={vi.fn()}
        onCopyLink={vi.fn()}
        copiedId={null}
      />
    );

    const badges = screen.getAllByText('Delegated');
    expect(badges).toHaveLength(1);
  });

  it('4. EmployeeTicketDetails enforces tracking-only delegation, shows delegate closure attribution, and renders owner delegation panel', async () => {
    vi.mocked(ticketsApi.listDelegations).mockResolvedValue([]);

    // Tracking-only delegate on RESL ticket cannot click Review & Verify Closure
    useAppStore.setState({
      employeeMatchToken: 'match-tok-1',
      employeeProfile: {
        employeeId: 'FS-1042',
        fullName: 'Juan Dela Cruz',
        company: 'Five Star Bus',
        location: 'Pasay Terminal',
        department: 'Operations',
      },
      verifiedTicketCanClose: false,
    });

    const { rerender } = render(<EmployeeTicketDetails ticket={baseTicket} onBack={vi.fn()} />);
    expect(screen.getByText('Delegated Access')).toBeTruthy();
    expect(screen.getByText(/Tracking-only delegation/i)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Review & Verify Closure/i })).toBeNull();

    // Closed via delegation shows delegate confirmation banner + owner sees delegation panel
    useAppStore.setState({
      employeeProfile: {
        employeeId: 'FS-1001',
        fullName: 'Maria Santos',
        company: 'Five Star Bus',
        location: 'Pasay Terminal',
        department: 'Operations',
      },
    });

    const closedViaDelegate: Ticket = {
      ...baseTicket,
      status: 'CLSD',
      closureReason: 'requester_confirmed',
      confirmedBy: 'Juan Dela Cruz',
      confirmedViaDelegationId: 'del-1',
      userConfirmedAt: '2026-12-09T09:15:00Z',
    };

    rerender(<EmployeeTicketDetails ticket={closedViaDelegate} onBack={vi.fn()} />);
    expect(screen.getByText('Closed via Delegate Confirmation')).toBeTruthy();
    expect(screen.getByText(/Juan Dela Cruz/)).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByTestId('ticket-delegations-panel')).toBeTruthy();
      expect(screen.getByText('Authorized Representatives')).toBeTruthy();
    });
  });

  it('ReassignRequesterPanel hides when disabled and submits reassignment flags', async () => {
    vi.spyOn(directoryApi, 'lookupEmployee').mockResolvedValue({
      id: 'emp-uuid-2099',
      employee_id: '2099',
      full_name: 'Carlos Reyes',
      email: 'carlos@example.com',
      company_id: 'comp-1',
      company_name: 'Five Star Bus',
      location_id: 'loc-1',
      location_name: 'Cubao Terminal',
      department_id: 'dept-1',
      department_name: 'Maintenance',
      is_active: true,
    });
    const reassignSpy = vi.spyOn(ticketsApi, 'reassignRequester').mockResolvedValue({
      id: 't-reassign-1',
      ticket_code: 'FS-9001',
      company_id: 'comp-1',
      company: 'Five Star Bus',
      location_id: 'loc-1',
      location: 'Cubao Terminal',
      department_id: 'dept-1',
      department: 'Maintenance',
      requester_name: 'Carlos Reyes',
      employee_id: 'emp-uuid-2099',
      reporter_employee_id: 'emp-uuid-1001',
      reporter_name: 'Maria Santos',
      task_code: 'PC-TS',
      task: 'PC Troubleshooting',
      description: 'Monitor request',
      status: 'OPEN',
      month: 'December',
      date_started: '2026-12-23',
      created_at: '2026-12-23T08:00:00Z',
    } as never);

    const ticket: Ticket = {
      ...baseTicket,
      id: 't-reassign-1',
      status: 'OPEN',
      reporterName: undefined,
    };

    const { rerender } = render(<ReassignRequesterPanel ticket={ticket} canReassign={false} />);
    expect(screen.queryByTestId('reassign-requester-panel')).toBeNull();

    rerender(<ReassignRequesterPanel ticket={ticket} canReassign={true} />);
    fireEvent.click(screen.getByRole('button', { name: /Reassign Requester/i }));
    fireEvent.change(screen.getByPlaceholderText(/2099, NE-0001/i), {
      target: { value: '2099' },
    });

    await waitFor(() => {
      expect(screen.getByTestId('reassign-target-preview')).toBeTruthy();
    });

    fireEvent.click(
      screen.getByLabelText(/Also grant original reporter permission to confirm\/reopen closure/i)
    );
    fireEvent.click(screen.getByRole('button', { name: /Confirm Reassignment/i }));

    await waitFor(() => {
      expect(reassignSpy).toHaveBeenCalledWith('t-reassign-1', {
        target_kind: 'employee',
        target_id: 'emp-uuid-2099',
        replace_reporter: false,
        grant_reporter_confirm: true,
      });
    });
  });

  it('ReassignRequesterPanel searches employees & non-employees by name and creates non-employee profiles inline', async () => {
    useAppStore.setState({
      serverDictionaries: {
        companies: [{ id: 'comp-1', code: 'FSB', name: 'Five Star Bus' }],
        locations: [{ id: 'loc-1', code: 'CUB', name: 'Cubao Terminal' }],
        departments: [{ id: 'dept-1', code: 'OPS', name: 'Operations' }],
        tasks: [],
        location_departments: [{ location_id: 'loc-1', department_id: 'dept-1' }],
      } as never,
    });

    vi.spyOn(directoryApi, 'duplicateCheck').mockResolvedValue({ matches: [] } as never);
    const staffSearchSpy = vi.spyOn(directoryApi, 'getStaffEmployees').mockResolvedValue([
      {
        id: 'emp-uuid-3001',
        employee_id: '3001',
        full_name: 'Reyes, Ana',
        email: 'ana@example.com',
        company_id: 'comp-1',
        company_name: 'Five Star Bus',
        location_id: 'loc-1',
        location_name: 'Cubao Terminal',
        department_id: 'dept-1',
        department_name: 'Operations',
        is_active: true,
      },
    ]);
    const nonEmpSearchSpy = vi.spyOn(directoryApi, 'listRequesters').mockResolvedValue([
      {
        id: 'req-uuid-ne1',
        requester_type: 'nonemployee',
        full_name: 'Reyes, Alex',
        external_ref: 'NE-0009',
        company_id: 'comp-1',
        location_id: 'loc-1',
        department_id: 'dept-1',
        is_active: true,
      } as never,
    ]);
    const registerSpy = vi.spyOn(directoryApi, 'registerNonEmployeeRequester').mockResolvedValue({
      id: 'req-uuid-new',
      requester_type: 'nonemployee',
      full_name: 'Cruz, Juan',
      external_ref: 'NE-0010',
      company_id: 'comp-1',
      location_id: 'loc-1',
      department_id: 'dept-1',
      is_active: true,
    } as never);
    const reassignSpy = vi.spyOn(ticketsApi, 'reassignRequester').mockResolvedValue({
      id: 't-reassign-2',
      ticket_code: 'FS-9002',
      company_id: 'comp-1',
      location_id: 'loc-1',
      department_id: 'dept-1',
      requester_name: 'Cruz, Juan',
      reporter_name: 'Maria Santos',
      task_code: 'PC-TS',
      task: 'PC Troubleshooting',
      description: 'Monitor request',
      status: 'OPEN',
      month: 'December',
      date_started: '2026-12-23',
      created_at: '2026-12-23T08:00:00Z',
    } as never);

    const ticket: Ticket = {
      ...baseTicket,
      id: 't-reassign-2',
      companyId: 'comp-1',
      locationId: 'loc-1',
      departmentId: 'dept-1',
      status: 'OPEN',
      reporterName: undefined,
    };

    render(<ReassignRequesterPanel ticket={ticket} canReassign={true} />);
    fireEvent.click(screen.getByRole('button', { name: /Reassign Requester/i }));

    // 1. Unified name search returns both employee and non-employee matches
    const searchInput = screen.getByPlaceholderText(/2099, NE-0001/i);
    fireEvent.change(searchInput, { target: { value: 'Reyes' } });

    await waitFor(() => {
      expect(staffSearchSpy).toHaveBeenCalledWith({ q: 'Reyes', is_active: true, limit: 8 });
      expect(nonEmpSearchSpy).toHaveBeenCalledWith({
        requester_type: 'nonemployee',
        q: 'Reyes',
        limit: 8,
      });
      expect(screen.getByTestId('reassign-search-matches')).toBeTruthy();
      expect(screen.getByText('Reyes, Ana (FS-3001)')).toBeTruthy();
      expect(screen.getByText('Reyes, Alex (NE-0009)')).toBeTruthy();
    });

    // 2. Selecting a match sets target preview
    fireEvent.click(screen.getByText('Reyes, Ana (FS-3001)'));
    expect(screen.getByTestId('reassign-target-preview').textContent).toContain('Reyes, Ana');

    // 3. Inline non-employee creation pre-fills name and ticket org scope, then auto-selects (two-step)
    fireEvent.change(searchInput, { target: { value: 'Juan Cruz' } });
    fireEvent.click(screen.getByRole('button', { name: /\+ Create Non-Employee Profile/i }));

    expect(screen.getByTestId('reassign-create-nonemp-form')).toBeTruthy();
    const nameInput = screen.getByPlaceholderText(/Reyes, Alex/i) as HTMLInputElement;
    expect(nameInput.value).toBe('Cruz, Juan');
    expect((screen.getByLabelText('Non-employee company') as HTMLSelectElement).value).toBe('comp-1');
    expect((screen.getByLabelText('Non-employee location') as HTMLSelectElement).value).toBe('loc-1');
    expect((screen.getByLabelText('Non-employee department') as HTMLSelectElement).value).toBe('dept-1');

    fireEvent.click(screen.getByRole('button', { name: /Save Non-Employee Profile/i }));

    await waitFor(() => {
      expect(registerSpy).toHaveBeenCalledWith({
        full_name: 'Cruz, Juan',
        email: null,
        external_ref: null,
        company_id: 'comp-1',
        location_id: 'loc-1',
        department_id: 'dept-1',
      });
      expect(screen.getByTestId('reassign-target-preview').textContent).toContain('Cruz, Juan (NE-0010)');
    });

    // Must not auto-reassign until Confirm Reassignment is clicked
    expect(reassignSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Confirm Reassignment/i }));
    await waitFor(() => {
      expect(reassignSpy).toHaveBeenCalledWith('t-reassign-2', {
        target_kind: 'requester',
        target_id: 'req-uuid-new',
        replace_reporter: false,
        grant_reporter_confirm: false,
      });
    });
  });
});
