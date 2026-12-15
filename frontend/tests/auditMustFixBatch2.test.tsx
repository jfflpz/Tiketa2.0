// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { KioskIntakeForm } from '../src/features/kiosk/components/KioskIntakeForm';
import { KioskTrackLookupTab } from '../src/features/kiosk/components/KioskTrackLookupTab';
import { JobLogDrawer } from '../src/components/tickets/JobLogDrawer';
import { useAppStore } from '../src/store/useAppStore';
import { categoriesApi, ticketsApi } from '../src/api/client';
import type { Ticket } from '../src/types/ticket';

vi.mock('../src/api/client', async () => {
  const actual = await vi.importActual<typeof import('../src/api/client')>('../src/api/client');
  return {
    ...actual,
    categoriesApi: {
      ...actual.categoriesApi,
      listPublic: vi.fn(),
    },
    ticketsApi: {
      ...actual.ticketsApi,
      trackTicket: vi.fn(),
      getComments: vi.fn().mockResolvedValue([]),
      getTicketActivity: vi.fn().mockResolvedValue({ items: [], total: 0, offset: 0, limit: 20 }),
      listDelegations: vi.fn().mockResolvedValue([]),
    },
  };
});

const baseTicket: Ticket = {
  id: 'ticket-2',
  ticketCode: 'T-2612-2002',
  company: 'Five Star Bus',
  companyCode: 'FSB',
  mode: 'SITE',
  department: 'Operations',
  departmentCode: 'OPS',
  requestor: 'Maria Santos',
  task: 'Printer Issue',
  taskCode: 'PRN-TS',
  description: 'Thermal printer jam',
  month: 'December 2026',
  dateStarted: '2026-12-09',
  timeStarted: '08:00:00',
  status: 'RESL',
  priority: 'Medium',
  location: 'Pasay Terminal',
  locationCode: 'PSY',
  workedBy: 'Tech Alex',
  workedById: 'u-tech',
  createdAt: '2026-12-09T08:00:00Z',
};

describe('Audit Must-Fix Batch 2: Kiosk, Drawer & Export UI Bugs', () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('1. KioskIntakeForm renders subcategory selector once, strips non-digits, and blocks blank behalf ID', async () => {
    vi.mocked(categoriesApi.listPublic).mockResolvedValueOnce([
      {
        code: 'PRN-TS',
        name: 'Printer Issue',
        parent_code: null,
        default_risk: 'Medium',
        effective_risk: 'Medium',
        risk_source: 'explicit',
        is_active: true,
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-01T00:00:00Z',
        children: [
          {
            code: 'PRN-THERMAL',
            name: 'Thermal Printer',
            parent_code: 'PRN-TS',
            default_risk: null,
            effective_risk: 'Medium',
            risk_source: 'inherited',
            is_active: true,
            created_at: '2026-12-01T00:00:00Z',
            updated_at: '2026-12-01T00:00:00Z',
          },
        ],
      },
    ]);

    const onBehalfChange = vi.fn();

    render(
      <KioskIntakeForm
        employeeId="1042"
        onEmployeeIdChange={vi.fn()}
        registeredEmail="maria@example.com"
        onRegisteredEmailChange={vi.fn()}
        isMatching={false}
        isMatched={true}
        matchError={null}
        cooldownSeconds={0}
        onContinueMatching={vi.fn()}
        employeeProfile={{
          fullName: 'Maria Santos',
          company: 'Five Star Bus',
          location: 'Pasay Terminal',
          department: 'Operations',
        }}
        locationState={{ status: 'idle', observationId: null, accuracy: null, capturedAt: null, message: '' }}
        onCaptureLocation={vi.fn()}
        activeHubName="Pasay Terminal"
        selectedTask="PRN-TS"
        onSelectTask={vi.fn()}
        description=""
        onDescriptionChange={vi.fn()}
        isReportingOnBehalf={true}
        onToggleReportingOnBehalf={vi.fn()}
        actualRequesterEmployeeId=""
        onActualRequesterEmployeeIdChange={onBehalfChange}
        isSubmitting={false}
        onSubmit={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getAllByText('Thermal Printer')).toHaveLength(1);
    });

    const behalfInput = screen.getByPlaceholderText(/Enter affected employee ID/i);
    fireEvent.change(behalfInput, { target: { value: 'FS-2099' } });
    expect(onBehalfChange).toHaveBeenCalledWith('2099');

    const submitBtn = screen.getByRole('button', { name: /Submit Help Request/i }) as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(true);
  });

  it('2. KioskTrackLookupTab "Track Another Ticket" clears URL-loaded ticket without re-fetching', async () => {
    vi.mocked(ticketsApi.trackTicket).mockResolvedValue({
      ticket_code: 'T-2612-2002',
      status: 'PROG',
      task_code: 'PRN-TS',
      location_id: 'loc-1',
      department_id: 'dept-1',
      company_id: 'comp-1',
      created_at: '2026-12-09T08:00:00Z',
      date_started: '2026-12-09',
    } as any);

    render(<KioskTrackLookupTab initialCode="T-2612-2002" />);

    await waitFor(() => {
      expect(screen.getByText('T-2612-2002')).toBeTruthy();
    });
    expect(ticketsApi.trackTicket).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getAllByRole('button', { name: /Track Another Ticket/i })[0]);

    await waitFor(() => {
      expect(screen.getByText('Track Ticket by Code')).toBeTruthy();
    });
    expect(ticketsApi.trackTicket).toHaveBeenCalledTimes(1);
  });

  it('3. JobLogDrawer displays Reopen Ticket button for supervisor with admin parity', () => {
    useAppStore.setState({
      selectedTicketId: baseTicket.id,
      inspectedTicket: baseTicket,
      tickets: [baseTicket],
      currentUser: {
        id: 'u-sup',
        name: 'Supervisor',
        email: 'sup@example.com',
        role: 'supervisor',
        title: 'Supervisor',
        avatar: 'SV',
      },
      fetchTicketCommentsApi: vi.fn().mockResolvedValue(undefined),
    });

    render(<JobLogDrawer />);
    expect(screen.getByRole('button', { name: /Reopen Ticket/i })).toBeTruthy();
  });
});
