import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MyProfileModal } from '../src/features/profile/MyProfileModal';
import { StaffLoginModal } from '../src/features/auth/StaffLoginModal';
import { authApi } from '../src/api/client';
import { useAppStore } from '../src/store/useAppStore';

describe('Sub-sprint 3 F-B3: Owner-controlled password change & recovery', () => {
  beforeEach(() => {
    cleanup();
    vi.restoreAllMocks();
    useAppStore.setState({
      currentUser: {
        id: 'user-1',
        name: 'Juan Dela Cruz',
        email: 'juan@fivestar.com.ph',
        username: 'jdelacruz',
        role: 'it',
        title: 'IT Support Specialist',
        avatar: 'JD',
      },
      loginModalRole: 'it',
      logoutToKiosk: vi.fn().mockResolvedValue(undefined),
    });
  });

  it('submits change-password with confirm_password and triggers re-login', async () => {
    const changeSpy = vi.spyOn(authApi, 'changePassword').mockResolvedValue({ detail: 'Password updated' });
    const onClose = vi.fn();

    render(<MyProfileModal isOpen={true} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /Change Password/i }));

    fireEvent.change(screen.getByPlaceholderText('Current password'), { target: { value: 'OldPassword123!' } });
    fireEvent.change(screen.getByPlaceholderText('New password (min. 12 characters)'), { target: { value: 'NewPassword123!' } });
    fireEvent.change(screen.getByPlaceholderText('Confirm new password'), { target: { value: 'NewPassword123!' } });
    fireEvent.click(screen.getByRole('button', { name: /Update Password & Re-Login/i }));

    await waitFor(() => {
      expect(changeSpy).toHaveBeenCalledWith({
        current_password: 'OldPassword123!',
        new_password: 'NewPassword123!',
        confirm_password: 'NewPassword123!',
      });
    });
    expect(useAppStore.getState().logoutToKiosk).toHaveBeenCalledWith({ rememberProfile: false });
  });

  it('submits password-recovery request and confirm with confirm_password', async () => {
    const reqSpy = vi.spyOn(authApi, 'requestPasswordRecovery').mockResolvedValue({ detail: 'Sent' });
    const confSpy = vi.spyOn(authApi, 'confirmPasswordRecovery').mockResolvedValue({ detail: 'Updated' });

    render(<StaffLoginModal />);
    fireEvent.click(screen.getByRole('button', { name: /Forgot password\?/i }));

    fireEvent.change(screen.getByPlaceholderText(/Enter your staff username or registered email/i), {
      target: { value: 'jdelacruz' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Send Recovery Code/i }));

    await waitFor(() => {
      expect(reqSpy).toHaveBeenCalledWith({ identifier: 'jdelacruz' });
    });

    const tokenInput = await screen.findByPlaceholderText('Enter recovery token / code');
    fireEvent.change(tokenInput, { target: { value: 'TOKEN-999999999999' } });
    fireEvent.change(screen.getByPlaceholderText('New password (min. 12 characters)'), { target: { value: 'RecoveredPass123!' } });
    fireEvent.change(screen.getByPlaceholderText('Confirm new password'), { target: { value: 'RecoveredPass123!' } });
    fireEvent.click(screen.getByRole('button', { name: /Confirm Password Recovery/i }));

    await waitFor(() => {
      expect(confSpy).toHaveBeenCalledWith({
        token: 'TOKEN-999999999999',
        new_password: 'RecoveredPass123!',
        confirm_password: 'RecoveredPass123!',
      });
    });
  });
});
