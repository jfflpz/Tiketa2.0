// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MyProfileModal } from '../src/features/profile/MyProfileModal';
import { useAppStore } from '../src/store/useAppStore';
import { authApi } from '../src/api/client';

vi.mock('../src/api/client', async () => {
  const actual = await vi.importActual<typeof import('../src/api/client')>('../src/api/client');
  return {
    ...actual,
    authApi: {
      ...actual.authApi,
      requestEmailChange: vi.fn(),
      confirmEmailChange: vi.fn(),
    },
  };
});

describe('MyProfileModal verified email change', () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({
      currentUser: {
        id: 'sup-1',
        name: 'Supervisor User',
        email: 'old.sup@fivestarbus.com',
        role: 'supervisor',
      } as any,
      itTeamMembers: [
        {
          id: 'sup-1',
          name: 'Supervisor User',
          username: 'supervisor',
          email: 'old.sup@fivestarbus.com',
          role: 'Supervisor',
          systemRole: 'supervisor',
          avatar: '',
          department: 'IT',
          status: 'active',
          primaryLocation: 'Pasay',
          ticketsClosed: 0,
          activeTickets: 0,
          flameScore: 0,
        },
      ],
      toasts: [],
    });
  });

  it('sends verification code to new email and updates store email after code match', async () => {
    vi.mocked(authApi.requestEmailChange).mockResolvedValueOnce({
      message: 'Verification code sent to new.sup@fivestarbus.com.',
    });
    vi.mocked(authApi.confirmEmailChange).mockResolvedValueOnce({
      id: 'sup-1',
      email: 'new.sup@fivestarbus.com',
    });

    render(<MyProfileModal isOpen={true} onClose={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Change Email' }));
    fireEvent.change(screen.getByPlaceholderText('New email address'), {
      target: { value: 'new.sup@fivestarbus.com' },
    });
    fireEvent.change(screen.getByPlaceholderText('Current password'), {
      target: { value: 'SupervisorPass123!' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send Verification Code' }));

    await waitFor(() => {
      expect(authApi.requestEmailChange).toHaveBeenCalledWith({
        current_password: 'SupervisorPass123!',
        new_email: 'new.sup@fivestarbus.com',
      });
    });

    const codeInput = await screen.findByPlaceholderText('6-digit verification code');
    fireEvent.change(codeInput, { target: { value: '482910' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify & Update Email' }));

    await waitFor(() => {
      expect(authApi.confirmEmailChange).toHaveBeenCalledWith({ code: '482910' });
      expect(useAppStore.getState().currentUser?.email).toBe('new.sup@fivestarbus.com');
      expect(useAppStore.getState().itTeamMembers[0].email).toBe('new.sup@fivestarbus.com');
    });
  });
});
