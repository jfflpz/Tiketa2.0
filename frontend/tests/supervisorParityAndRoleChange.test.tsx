import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { EditITStaffModal } from '../src/features/team/components/EditITStaffModal';
import { CreateITStaffModal } from '../src/features/team/components/CreateITStaffModal';
import { PendingApprovalsQueue } from '../src/features/team/components/PendingApprovalsQueue';
import { accountRequestsApi, adminApi, ticketsApi } from '../src/api/client';
import { useAppStore } from '../src/store/useAppStore';
import { canEditTicket, canMutateTicket } from '../src/utils/ticketPermissions';
import type { TeamMember } from '../src/types/team';

vi.mock('../src/api/client', async () => {
  const actual = await vi.importActual('../src/api/client');
  return {
    ...actual,
    accountRequestsApi: {
      list: vi.fn(),
      create: vi.fn(),
      approve: vi.fn(),
      reject: vi.fn(),
    },
    adminApi: {
      updateUser: vi.fn(),
      getUsers: vi.fn().mockResolvedValue([]),
      updateUsername: vi.fn(),
      resetUserPassword: vi.fn(),
      unlockUserLogin: vi.fn(),
    },
    ticketsApi: {
      ...(actual as any).ticketsApi,
      pauseTicketWork: vi.fn(),
      resumeTicketWork: vi.fn(),
      startRepair: vi.fn(),
      updateServiceRecord: vi.fn(),
    },
  };
});

const baseMember: TeamMember = {
  id: 'u-stephen',
  name: 'Stephen Miralles',
  username: 'stephen',
  email: 'stephen@fivestarbus.com',
  role: 'Field Technician',
  systemRole: 'it',
  avatar: 'SM',
  department: 'Terminal Support & Operations',
  status: 'active',
  availabilityStatus: 'available',
  primaryLocation: 'Cubao Maya (CMA)',
  ticketsClosed: 12,
  activeTickets: 1,
  flameScore: 80,
  is_active: true,
  custom_permissions: [],
};

describe('Role Change Governance & Supervisor Full Parity', () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({
      itTeamMembers: [baseMember],
      toasts: [],
    });
  });

  it('submits role_change proposal when admin changes role and does not send role to PATCH /admin/users', async () => {
    vi.mocked(accountRequestsApi.create).mockResolvedValue({
      id: 'req-rc-1',
      request_type: 'role_change',
      target_user_id: baseMember.id,
      username: 'stephen',
      email: 'stephen@fivestarbus.com',
      full_name: 'Stephen Miralles',
      role: 'admin',
      status: 'pending',
      requested_by_id: 'u-admin',
      created_at: '2026-12-15T00:00:00Z',
    });
    vi.mocked(adminApi.updateUser).mockResolvedValue({} as any);

    useAppStore.setState({
      currentUser: {
        id: 'u-admin',
        name: 'Admin User',
        username: 'admin',
        email: 'admin@fivestarbus.com',
        role: 'admin',
        title: 'Admin',
        avatar: 'AD',
      },
    });

    const ok = await useAppStore.getState().updateITMemberApi(baseMember.id, {
      name: 'Stephen Miralles',
      email: 'stephen@fivestarbus.com',
      systemRole: 'admin',
      department: baseMember.department,
      primaryLocation: baseMember.primaryLocation,
      is_active: true,
    });

    expect(ok).toBe(true);
    expect(accountRequestsApi.create).toHaveBeenCalledWith({
      request_type: 'role_change',
      target_user_id: baseMember.id,
      role: 'admin',
    });
    const updatePayload = vi.mocked(adminApi.updateUser).mock.calls[0]?.[1];
    expect(updatePayload).not.toHaveProperty('role');
  });

  it('allows supervisor to change role directly via PATCH /admin/users without approval proposal', async () => {
    vi.mocked(adminApi.updateUser).mockResolvedValue({} as any);

    useAppStore.setState({
      currentUser: {
        id: 'u-sup',
        name: 'Supervisor User',
        username: 'supervisor',
        email: 'sup@fivestarbus.com',
        role: 'supervisor',
        title: 'Supervisor',
        avatar: 'SU',
      },
    });

    const ok = await useAppStore.getState().updateITMemberApi(baseMember.id, {
      name: 'Stephen Miralles',
      email: 'stephen@fivestarbus.com',
      systemRole: 'admin',
      department: baseMember.department,
      primaryLocation: baseMember.primaryLocation,
      is_active: true,
    });

    expect(ok).toBe(true);
    expect(accountRequestsApi.create).not.toHaveBeenCalled();
    expect(adminApi.updateUser).toHaveBeenCalledWith(
      baseMember.id,
      expect.objectContaining({ role: 'admin' })
    );
  });

  it('shows Save Account Changes (direct) for supervisor and Submit for Approval for admin in EditITStaffModal', () => {
    useAppStore.setState({
      currentUser: {
        id: 'u-sup',
        name: 'Supervisor User',
        username: 'supervisor',
        email: 'sup@fivestarbus.com',
        role: 'supervisor',
        title: 'Supervisor',
        avatar: 'SU',
      },
    });

    const { rerender } = render(
      <EditITStaffModal isOpen={true} onClose={vi.fn()} member={baseMember} onSubmit={vi.fn()} />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Admin' }));
    expect(screen.getByText('Save Account Changes')).toBeTruthy();
    expect(screen.queryByText('Submit for Approval')).toBeNull();

    useAppStore.setState({
      currentUser: {
        id: 'u-admin',
        name: 'Admin User',
        username: 'admin',
        email: 'admin@fivestarbus.com',
        role: 'admin',
        title: 'Admin',
        avatar: 'AD',
      },
    });
    rerender(
      <EditITStaffModal isOpen={true} onClose={vi.fn()} member={baseMember} onSubmit={vi.fn()} />
    );
    expect(screen.getByText('Submit for Approval')).toBeTruthy();
  });

  it('renders Role Change badge in PendingApprovalsQueue and skips credential modal on approval', async () => {
    vi.mocked(accountRequestsApi.list).mockResolvedValue([
      {
        id: 'req-rc-2',
        request_type: 'role_change',
        target_user_id: baseMember.id,
        username: 'stephen',
        email: 'stephen@fivestarbus.com',
        full_name: 'Stephen Miralles',
        role: 'admin',
        department: 'IT Systems Administration',
        location_id: null,
        status: 'pending',
        requested_by_id: 'u-admin',
        requester_name: 'IT Analyst Jeff',
        created_at: '2026-12-15T00:00:00Z',
      },
    ]);
    vi.mocked(accountRequestsApi.approve).mockResolvedValue({
      user: {
        id: baseMember.id,
        username: 'stephen',
        email: 'stephen@fivestarbus.com',
        full_name: 'Stephen Miralles',
        role: 'admin',
        is_active: true,
      },
      temporary_password: null,
    });

    useAppStore.setState({
      currentUser: {
        id: 'u-sup',
        name: 'Supervisor User',
        username: 'supervisor',
        email: 'sup@fivestarbus.com',
        role: 'supervisor',
        title: 'Supervisor',
        avatar: 'SU',
      },
    });

    render(<PendingApprovalsQueue />);

    await waitFor(() => {
      expect(screen.getByText('Role Change')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /approve/i }));

    await waitFor(() => {
      expect(accountRequestsApi.approve).toHaveBeenCalledWith('req-rc-2');
    });
    expect(screen.queryByRole('dialog', { name: /Temporary Account Credentials/i })).toBeNull();
  });

  it('locks existing email in EditITStaffModal, edits title/dept/location, and triggers Unlock Login', async () => {
    vi.mocked(adminApi.unlockUserLogin).mockResolvedValue({ cleared: 2, username: 'stephen' });
    useAppStore.setState({
      serverDictionaries: {
        companies: [],
        locations: [{ id: 'loc-cma', code: 'CMA', name: 'Cubao Maya' }],
        departments: [],
        tasks: [],
        location_departments: [],
      },
      currentUser: {
        id: 'u-sup',
        name: 'Supervisor User',
        username: 'supervisor',
        email: 'sup@fivestarbus.com',
        role: 'supervisor',
        title: 'Supervisor',
        avatar: 'SU',
      },
    });

    const onSubmit = vi.fn().mockResolvedValue(true);
    render(
      <EditITStaffModal isOpen={true} onClose={vi.fn()} member={baseMember} onSubmit={onSubmit} />
    );

    const emailInput = screen.getByPlaceholderText('specialist@fivestar.com.ph') as HTMLInputElement;
    expect(emailInput.disabled).toBe(true);

    fireEvent.change(screen.getByPlaceholderText('e.g. IT Supervisor'), {
      target: { value: 'Senior IT Supervisor' },
    });
    fireEvent.change(screen.getByPlaceholderText('e.g. IT Operations'), {
      target: { value: 'Network & Depot Systems' },
    });
    fireEvent.change(screen.getByLabelText('Primary Location Hub'), {
      target: { value: 'loc-cma' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Unlock Login/i }));
    await waitFor(() => {
      expect(adminApi.unlockUserLogin).toHaveBeenCalledWith(baseMember.id);
    });

    fireEvent.click(screen.getByText('Save Account Changes'));
    expect(screen.getByText('Supervisor Authorization')).toBeTruthy();
    const passInputs = screen.getAllByPlaceholderText('Enter your current supervisor password');
    fireEvent.change(passInputs[passInputs.length - 1], { target: { value: 'SupSecret123!' } });
    fireEvent.click(screen.getByText('Authorize & Save'));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(
        baseMember.id,
        expect.objectContaining({
          staffTitle: 'Senior IT Supervisor',
          department: 'Network & Depot Systems',
          locationId: 'loc-cma',
        })
      );
    });
  });

  it('omits unused password input from CreateITStaffModal', () => {
    render(
      <CreateITStaffModal isOpen={true} onClose={vi.fn()} onSubmit={vi.fn().mockResolvedValue(true)} />
    );
    expect(screen.queryByPlaceholderText('Min. 12 characters')).toBeNull();
  });

  it('allows Supervisor fleet mutation via canMutateTicket while preserving strict canEditTicket', async () => {
    const supUser = {
      id: 'u-sup',
      name: 'Supervisor User',
      username: 'supervisor',
      email: 'sup@fivestarbus.com',
      role: 'supervisor' as const,
      title: 'Supervisor',
      avatar: 'SU',
    };
    const otherTicket = {
      id: 'tkt-other-1',
      ticketCode: 'T-2612-0001',
      status: 'PROG' as const,
      assigned_tech_id: 'u-tech-other',
      workedById: 'u-tech-other',
      workedBy: 'Other Tech',
      company: 'Five Star',
      companyCode: 'FSM',
      mode: 'SITE' as const,
      department: 'IT',
      departmentCode: 'IT',
      requestor: 'Emp',
      task: 'Network',
      taskCode: 'NET-CFG' as const,
      description: 'Slow Wi-Fi',
      month: 'December 2026',
      dateStarted: '2026-12-15',
      timeStarted: '09:00:00',
      location: 'Pasay',
      locationCode: 'PSY',
      priority: 'High' as const,
      intakeSource: 'PC Kiosk' as const,
      createdAt: '2026-12-15T01:00:00Z',
      isPaused: false,
    };

    expect(canEditTicket(supUser, otherTicket)).toBe(false);
    expect(canMutateTicket(supUser, otherTicket)).toBe(true);

    vi.mocked(ticketsApi.pauseTicketWork).mockResolvedValue({
      ...otherTicket,
      ticket_code: otherTicket.ticketCode,
      task_code: otherTicket.taskCode,
      is_paused: true,
    } as any);
    vi.mocked(ticketsApi.updateServiceRecord).mockResolvedValue({} as any);

    useAppStore.setState({
      currentUser: supUser,
      tickets: [otherTicket],
    });

    const paused = await useAppStore.getState().pauseTicketWorkApi(otherTicket.id, 'Waiting for parts');
    expect(paused).toBe(true);
    expect(ticketsApi.pauseTicketWork).toHaveBeenCalledWith(otherTicket.id, 'Waiting for parts');

    await useAppStore.getState().updateTicketDescription(otherTicket.id, 'Supervisor note');
    expect(ticketsApi.updateServiceRecord).toHaveBeenCalledWith(otherTicket.id, {
      diagnosis: 'Supervisor note',
    });
  });
});
