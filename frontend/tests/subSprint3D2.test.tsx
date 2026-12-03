// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { HeaderProfilePopover } from '../src/components/layout/header/HeaderProfilePopover';
import { ITStaffTable } from '../src/features/team/components/ITStaffTable';
import { EditITStaffModal } from '../src/features/team/components/EditITStaffModal';
import { useAppStore } from '../src/store/useAppStore';
import { usersApi } from '../src/api/client';
import type { TeamMember } from '../src/types/team';

vi.mock('../src/api/client', async () => {
  const actual = await vi.importActual<typeof import('../src/api/client')>('../src/api/client');
  return {
    ...actual,
    usersApi: {
      ...actual.usersApi,
      getStaffAvailability: vi.fn().mockResolvedValue([]),
      updateStaffAvailability: vi.fn(),
    },
    adminApi: {
      ...actual.adminApi,
      getUsers: vi.fn().mockResolvedValue([]),
    },
  };
});

const internUser = {
  id: 'intern-1',
  name: 'Alex Intern',
  username: 'alex.intern',
  email: 'alex@fivestar.com.ph',
  role: 'intern' as const,
  title: 'IT Intern',
  avatar: 'AI',
  availabilityStatus: 'available' as const,
  availabilityNote: null,
  availabilityUpdatedAt: '2026-12-03T01:00:00Z',
  availabilityUpdatedByName: null,
};

const sampleStaff: TeamMember[] = [
  {
    id: 'tech-1',
    name: 'Nathaniel D. Esguerra',
    username: 'nathaniel',
    email: 'nathaniel@fivestar.com.ph',
    role: 'Field Technician',
    systemRole: 'it',
    avatar: 'NE',
    department: 'Terminal Operations',
    status: 'active',
    primaryLocation: 'Pasay Terminal',
    ticketsClosed: 10,
    activeTickets: 2,
    flameScore: 90,
    is_active: true,
    availabilityStatus: 'busy',
    availabilityNote: 'On terminal dispatch',
    availabilityUpdatedAt: '2026-12-03T02:00:00Z',
    availabilityUpdatedById: 'sup-1',
    availabilityUpdatedByName: 'Maria Supervisor',
  },
  {
    id: 'tech-2',
    name: 'Juan Dela Cruz',
    username: 'juan',
    email: 'juan@fivestar.com.ph',
    role: 'Field Technician',
    systemRole: 'it',
    avatar: 'JD',
    department: 'IT Support',
    status: 'active',
    primaryLocation: 'Cubao Terminal',
    ticketsClosed: 5,
    activeTickets: 0,
    flameScore: 80,
    is_active: true,
    availabilityStatus: 'on_leave',
    availabilityNote: 'Annual leave',
    availabilityUpdatedAt: '2026-12-03T02:10:00Z',
    availabilityUpdatedById: 'sup-1',
    availabilityUpdatedByName: 'Maria Supervisor',
  },
];

describe('Sub-sprint 3 F-D2: Manual Staff Availability', () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(usersApi.updateStaffAvailability).mockReset();
    useAppStore.setState({
      currentUser: internUser,
      itTeamMembers: sampleStaff,
      staffAvailability: [],
      toasts: [],
    });
  });

  it('1. HeaderProfilePopover lets any staff role (including intern) update own availability + note', async () => {
    vi.mocked(usersApi.updateStaffAvailability).mockResolvedValueOnce({
      id: 'intern-1',
      username: 'alex.intern',
      email: 'alex@fivestar.com.ph',
      full_name: 'Alex Intern',
      role: 'intern',
      is_active: true,
      availability_status: 'busy',
      availability_note: 'Assisting Cubao rack',
      availability_updated_at: '2026-12-03T02:30:00Z',
      availability_updated_by_id: 'intern-1',
      availability_updated_by_name: 'Alex Intern',
    });

    render(<HeaderProfilePopover currentUser={internUser} onSignOut={vi.fn()} />);

    // Open profile popover
    fireEvent.click(screen.getByRole('button', { name: 'User Profile' }));
    expect(screen.getByText('My Availability')).toBeTruthy();

    // Select Busy & enter note
    fireEvent.click(screen.getByRole('button', { name: 'Busy' }));
    const noteInput = screen.getByPlaceholderText('Optional status note...');
    fireEvent.change(noteInput, { target: { value: 'Assisting Cubao rack' } });

    fireEvent.click(screen.getByRole('button', { name: 'Save Availability' }));

    await waitFor(() => {
      expect(usersApi.updateStaffAvailability).toHaveBeenCalledWith('intern-1', {
        availability_status: 'busy',
        availability_note: 'Assisting Cubao rack',
        expected_updated_at: '2026-12-03T01:00:00Z',
      });
    });

    const updatedUser = useAppStore.getState().currentUser;
    expect(updatedUser?.availabilityStatus).toBe('busy');
    expect(updatedUser?.availabilityNote).toBe('Assisting Cubao rack');
  });

  it('2. ITStaffTable displays availability badge, note, and attribution', () => {
    render(
      <ITStaffTable
        staff={sampleStaff}
        onEditMember={vi.fn()}
        onDeleteMember={vi.fn()}
      />
    );

    expect(screen.getByText('Busy')).toBeTruthy();
    expect(screen.getByText('On terminal dispatch')).toBeTruthy();
    expect(screen.getByText('On Leave')).toBeTruthy();
    expect(screen.getByText('Annual leave')).toBeTruthy();
    expect(screen.getAllByText('Updated by Maria Supervisor').length).toBe(2);
  });

  it('3. EditITStaffModal updates member availability with expected_updated_at', async () => {
    vi.mocked(usersApi.updateStaffAvailability).mockResolvedValueOnce({
      id: 'tech-1',
      username: 'nathaniel',
      email: 'nathaniel@fivestar.com.ph',
      full_name: 'Nathaniel D. Esguerra',
      role: 'it',
      is_active: true,
      availability_status: 'off_duty',
      availability_note: 'Shift ended',
      availability_updated_at: '2026-12-03T03:00:00Z',
      availability_updated_by_id: 'sup-1',
      availability_updated_by_name: 'Maria Supervisor',
    });

    render(
      <EditITStaffModal
        isOpen={true}
        onClose={vi.fn()}
        member={sampleStaff[0]}
        onSubmit={vi.fn().mockResolvedValue(true)}
      />
    );

    expect(screen.getByText('Manual Availability Status')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Off Duty' }));
    const noteInput = screen.getByPlaceholderText(/Optional availability note/i);
    fireEvent.change(noteInput, { target: { value: 'Shift ended' } });

    fireEvent.click(screen.getByRole('button', { name: 'Update Availability' }));

    await waitFor(() => {
      expect(usersApi.updateStaffAvailability).toHaveBeenCalledWith('tech-1', {
        availability_status: 'off_duty',
        availability_note: 'Shift ended',
        expected_updated_at: '2026-12-03T02:00:00Z',
      });
    });

    const updatedMember = useAppStore.getState().itTeamMembers.find((m) => m.id === 'tech-1');
    expect(updatedMember?.availabilityStatus).toBe('off_duty');
    expect(updatedMember?.availabilityNote).toBe('Shift ended');
  });

  it('4. updateStaffAvailabilityApi refreshes availability on 409 conflict and returns false', async () => {
    const fetchAvailSpy = vi.fn().mockResolvedValue(undefined);
    const fetchMembersSpy = vi.fn().mockResolvedValue(undefined);
    useAppStore.setState({
      fetchStaffAvailability: fetchAvailSpy,
      fetchITMembers: fetchMembersSpy,
    });

    vi.mocked(usersApi.updateStaffAvailability).mockRejectedValueOnce({
      response: {
        status: 409,
        data: { detail: 'Availability was modified concurrently; reload and retry' },
      },
    });

    const ok = await useAppStore.getState().updateStaffAvailabilityApi('tech-1', {
      availability_status: 'available',
      expected_updated_at: '2020-01-01T00:00:00Z',
    });

    expect(ok).toBe(false);
    expect(fetchAvailSpy).toHaveBeenCalled();
    expect(fetchMembersSpy).toHaveBeenCalled();
    const toasts = useAppStore.getState().toasts;
    expect(toasts.some((t) => t.title === 'Availability Update Failed')).toBe(true);
  });
});
