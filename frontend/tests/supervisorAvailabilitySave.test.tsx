// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { EditITStaffModal } from '../src/features/team/components/EditITStaffModal';
import { useAppStore } from '../src/store/useAppStore';
import type { TeamMember } from '../src/types/team';

describe('EditITStaffModal Supervisor availability-only save', () => {
  const member: TeamMember = {
    id: 'tech-uuid-1',
    name: 'Carlo Agan',
    username: 'carlo',
    email: 'carlo@fivestarbus.com',
    role: 'Field Technician',
    systemRole: 'it',
    avatar: '',
    department: 'Operations',
    status: 'active',
    primaryLocation: 'Pasay (PSY)',
    ticketsClosed: 10,
    activeTickets: 0,
    flameScore: 0,
    is_active: true,
    availabilityStatus: 'available',
    availabilityNote: null,
    availabilityUpdatedAt: '2026-12-12T08:00:00Z',
  };

  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('saves On-leave / availability change directly without Admin Authorization modal', async () => {
    const updateAvailMock = vi.fn().mockResolvedValue(true);
    useAppStore.setState({
      updateStaffAvailabilityApi: updateAvailMock,
    } as any);

    const onSubmitMock = vi.fn().mockResolvedValue(true);
    const onCloseMock = vi.fn();

    render(
      <EditITStaffModal
        isOpen={true}
        onClose={onCloseMock}
        member={member}
        onSubmit={onSubmitMock}
      />
    );

    fireEvent.click(screen.getByText('On-leave'));
    fireEvent.click(screen.getByText('Save Account Changes'));

    await waitFor(() => {
      expect(updateAvailMock).toHaveBeenCalledWith('tech-uuid-1', {
        availability_status: 'on_leave',
        availability_note: null,
        expected_updated_at: '2026-12-12T08:00:00Z',
      });
      expect(onCloseMock).toHaveBeenCalledTimes(1);
    });

    expect(onSubmitMock).not.toHaveBeenCalled();
    expect(screen.queryByText('Admin Authorization')).toBeNull();
  });
});
