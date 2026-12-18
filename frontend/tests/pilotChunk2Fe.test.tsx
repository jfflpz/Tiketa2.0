import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { CalendarDetailModal, type UnifiedCalendarEntry } from '../src/features/calendar/components/CalendarDetailModal';
import { EditITStaffModal } from '../src/features/team/components/EditITStaffModal';
import { useAppStore } from '../src/store/useAppStore';
import type { TeamMember } from '../src/types/team';
import type { BranchScheduleItem } from '../src/types/calendar';

vi.mock('../src/api/client', async () => {
  const actual = await vi.importActual('../src/api/client');
  return {
    ...(actual as Record<string, unknown>),
    adminApi: {
      updateUser: vi.fn().mockResolvedValue({}),
      updateUsername: vi.fn().mockResolvedValue({}),
      getUsers: vi.fn().mockResolvedValue([]),
      resetUserPassword: vi.fn(),
      unlockUserLogin: vi.fn().mockResolvedValue({ cleared: 0, username: 'peer' }),
    },
    accountRequestsApi: {
      list: vi.fn().mockResolvedValue([]),
      create: vi.fn().mockResolvedValue({ id: 'req-1' }),
      approve: vi.fn(),
      reject: vi.fn(),
    },
    ticketsApi: {
      ...(actual as any).ticketsApi,
      getTicket: vi.fn().mockResolvedValue(null),
    },
  };
});

import { adminApi } from '../src/api/client';

describe('Pilot Chunk 2 Frontend: Schedule Delete Confirmation & Admin/Supervisor Privacy', () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('requires inline confirmation before calling onDeleteSchedule in CalendarDetailModal', () => {
    const sched: BranchScheduleItem = {
      id: 'sched-1',
      technician_id: 'tech-1',
      technician_name: 'Tech One',
      technician_availability_status: 'available',
      location_id: 'loc-1',
      location_name: 'Cubao',
      scheduled_date: '2026-12-20',
      visit_type: 'Terminal Visit',
      notes: 'Routine check',
      status: 'scheduled',
      created_by_id: 'sup-1',
      created_by_name: 'Supervisor One',
      created_at: '2026-12-16T00:00:00Z',
    };
    const entry: UnifiedCalendarEntry = {
      key: 'sched-sched-1',
      technicianId: 'tech-1',
      technicianName: 'Tech One',
      locationName: 'Cubao',
      scheduledDate: '2026-12-20',
      status: 'scheduled',
      visitType: 'Terminal Visit',
      schedule: sched,
    };
    const onDeleteSchedule = vi.fn();

    render(
      <CalendarDetailModal
        entry={entry}
        currentUserId="sup-1"
        currentUserRole="supervisor"
        isLead={true}
        isMutatingSchedule={false}
        onClose={vi.fn()}
        onOpenTicketDrawer={vi.fn()}
        onRescheduleAssignment={vi.fn()}
        onEditSchedule={vi.fn()}
        onDeleteSchedule={onDeleteSchedule}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Remove/i }));
    expect(onDeleteSchedule).not.toHaveBeenCalled();
    expect(screen.getByText('Remove visit?')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onDeleteSchedule).not.toHaveBeenCalled();
    expect(screen.queryByText('Remove visit?')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Remove/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Remove' }));
    expect(onDeleteSchedule).toHaveBeenCalledTimes(1);
    expect(onDeleteSchedule).toHaveBeenCalledWith(sched);
  });

  it('locks personal fields & username for peer Admin/Supervisor in EditITStaffModal and omits them from payload', async () => {
    const peerAdmin: TeamMember = {
      id: 'admin-2',
      name: 'Peer Admin',
      username: 'peer_admin',
      email: 'peer@fivestar.com.ph',
      role: 'System Admin',
      systemRole: 'admin',
      staffTitle: 'Ops Admin',
      avatar: 'PA',
      department: 'IT Operations',
      status: 'active',
      availabilityStatus: 'available',
      primaryLocation: 'Pasay (PSY)',
      locationId: 'loc-psy',
      ticketsClosed: 5,
      activeTickets: 0,
      flameScore: 70,
      is_active: true,
      custom_permissions: [],
    };

    useAppStore.setState({
      currentUser: {
        id: 'sup-1',
        name: 'Supervisor User',
        username: 'sup_one',
        email: 'sup@fivestar.com.ph',
        role: 'supervisor',
        title: 'Supervisor',
        avatar: 'SU',
      },
      itTeamMembers: [peerAdmin],
    });

    const onSubmit = vi.fn().mockResolvedValue(true);
    render(
      <EditITStaffModal isOpen={true} onClose={vi.fn()} member={peerAdmin} onSubmit={onSubmit} />
    );

    expect(screen.getByTestId('peer-lead-privacy-notice')).toBeTruthy();
    expect((screen.getByPlaceholderText('e.g. jdoe_it') as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByPlaceholderText('e.g. John Doe') as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByPlaceholderText('specialist@fivestar.com.ph') as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByPlaceholderText('e.g. IT Supervisor') as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByPlaceholderText('e.g. IT Operations') as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText('Primary Location Hub') as HTMLSelectElement).disabled).toBe(true);

    // Governance controls remain usable and do not include personal fields in submit payload
    fireEvent.click(screen.getByText('Save Account Changes'));
    fireEvent.change(screen.getByPlaceholderText('Enter your current supervisor password'), {
      target: { value: 'SecretPass123!' },
    });
    fireEvent.click(screen.getByText('Authorize & Save'));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledTimes(1);
    });
    const sentPayload = onSubmit.mock.calls[0][1];
    expect(sentPayload.name).toBeUndefined();
    expect(sentPayload.email).toBeUndefined();
    expect(sentPayload.username).toBeUndefined();
    expect(sentPayload.staffTitle).toBeUndefined();
    expect(sentPayload.department).toBeUndefined();
    expect(sentPayload.locationId).toBeUndefined();
  });

  it('updateITMemberApi omits personal fields & username updates when targeting a peer Admin/Supervisor', async () => {
    const peerSup: TeamMember = {
      id: 'sup-2',
      name: 'Peer Supervisor',
      username: 'peer_sup',
      email: 'peersup@fivestar.com.ph',
      role: 'Supervisor',
      systemRole: 'supervisor',
      avatar: 'PS',
      department: 'IT Ops',
      status: 'active',
      availabilityStatus: 'available',
      primaryLocation: 'Pasay',
      locationId: 'loc-1',
      ticketsClosed: 0,
      activeTickets: 0,
      flameScore: 0,
      is_active: true,
      custom_permissions: [],
    };

    useAppStore.setState({
      currentUser: {
        id: 'sup-1',
        name: 'Current Sup',
        username: 'sup_one',
        email: 'sup1@fivestar.com.ph',
        role: 'supervisor',
        title: 'Supervisor',
        avatar: 'CS',
      },
      itTeamMembers: [peerSup],
      fetchITMembers: vi.fn().mockResolvedValue(undefined),
    });

    const ok = await useAppStore.getState().updateITMemberApi('sup-2', {
      name: 'Tampered Name',
      username: 'tampered_user',
      department: 'Tampered Dept',
      locationId: 'loc-999',
      systemRole: 'supervisor',
      custom_permissions: ['analytics:view'],
      is_active: true,
    });

    expect(ok).toBe(true);
    expect(adminApi.updateUsername).not.toHaveBeenCalled();
    expect(adminApi.updateUser).toHaveBeenCalledWith('sup-2', {
      custom_permissions: ['analytics:view'],
    });
  });
});
