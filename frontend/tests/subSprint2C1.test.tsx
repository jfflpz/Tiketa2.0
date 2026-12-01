import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { JobLogDrawerTimeline } from '../src/components/tickets/drawer/JobLogDrawerTimeline';
import { ticketsApi } from '../src/api/client';

describe('Sub-sprint 2 F-C1: JobLogDrawerTimeline (TicketActivityPage contract)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders backend TicketActivityPage events, retries on error, and paginates with offset/limit', async () => {
    const activitySpy = vi
      .spyOn(ticketsApi, 'getTicketActivity')
      .mockRejectedValueOnce(new Error('Network error'))
      .mockResolvedValueOnce({
        total: 25,
        offset: 0,
        limit: 20,
        items: Array.from({ length: 20 }, (_, i) => ({
          id: `act-${i + 1}`,
          ticket_id: 't-100',
          actor_name: i === 0 ? 'Juan Dela Cruz' : `Tech ${i + 1}`,
          actor_role: 'it',
          event_type: i === 0 ? 'ticket_claimed' : 'ticket_updated',
          changes: i === 0 ? { status: { from: 'OPEN', to: 'PROG' } } : {},
          created_at: '2026-12-01T08:00:00Z',
        })),
      })
      .mockResolvedValueOnce({
        total: 25,
        offset: 20,
        limit: 20,
        items: [
          {
            id: 'act-21',
            ticket_id: 't-100',
            actor_name: 'Maria Santos',
            actor_role: 'supervisor',
            event_type: 'ticket_created',
            changes: {},
            created_at: '2026-12-01T07:00:00Z',
          },
        ],
      });

    render(<JobLogDrawerTimeline ticketId="t-100" />);

    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: /Retry/i }));

    await screen.findByText('ticket_claimed');
    expect(screen.getByText(/status: OPEN → PROG/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Load older activity/i }));
    await screen.findByText('ticket_created');
    expect(activitySpy).toHaveBeenNthCalledWith(3, 't-100', { offset: 20, limit: 20 });
  });
});
