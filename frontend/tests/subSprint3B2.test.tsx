import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { CreateITStaffModal } from '../src/features/team/components/CreateITStaffModal';

describe('Sub-sprint 3 F-B2: Server-generated usernames & collision explanation', () => {
  beforeEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('allows blank username, displays server-generated username, and explains numeric-suffix collision', async () => {
    const onSubmit = vi.fn().mockResolvedValue({ username: 'juan.dela.cruz2', collision: true });
    const onClose = vi.fn();

    render(
      <CreateITStaffModal
        isOpen={true}
        onClose={onClose}
        onSubmit={onSubmit}
      />
    );

    fireEvent.change(screen.getByPlaceholderText('Min. 12 characters'), {
      target: { value: 'ValidPassword123!' },
    });
    fireEvent.change(screen.getByPlaceholderText('e.g. Angelo P. Cruz'), {
      target: { value: 'Juan Dela Cruz' },
    });
    fireEvent.change(screen.getByPlaceholderText('a.cruz@fivestar.com.ph'), {
      target: { value: 'juan2@fivestar.com.ph' },
    });

    const submitBtn = screen.getByRole('button', { name: /Submit Proposal for Approval/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({
          username: '',
          name: 'Juan Dela Cruz',
          email: 'juan2@fivestar.com.ph',
        })
      );
    });

    const status = await screen.findByRole('status');
    expect(status.textContent).toContain('juan.dela.cruz2');
    expect(status.textContent).toContain('unique numeric suffix');
  });
});
