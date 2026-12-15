import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { DEFAULT_ROLE_PERMISSIONS, ROLE_ALLOWED_VIEWS, getAllowedViewsForUser } from '../src/utils/permissions';
import { canEditTicket } from '../src/utils/ticketPermissions';
import { Sidebar } from '../src/components/layout/Sidebar';
import { TicketListsView } from '../src/features/tickets/TicketListsView';
import { JobLogDrawer } from '../src/components/tickets/JobLogDrawer';
import { useAppStore } from '../src/store/useAppStore';
import type { Ticket } from '../src/types/ticket';

const supervisorUser = {
  id: 'sup-1',
  name: 'Maria Clara (Supervisor)',
  username: 'maria.supervisor',
  email: 'maria@fivestar.com.ph',
  role: 'supervisor' as const,
  title: 'Supervisor',
  staffTitle: 'Supervisor',
  avatar: 'MC',
};

const sampleTickets: Ticket[] = [
  {
    id: 'tkt-open-1',
    ticketCode: 'T-2612-0001',
    company: 'Five Star Bus',
    companyCode: 'FSB',
    mode: 'SITE',
    department: 'Operations',
    departmentCode: 'OPS',
    month: '2026-12',
    createdAt: '2026-12-02T09:00:00Z',
    requestor: 'Juan Dela Cruz',
    task: 'Printer Troubleshoot',
    taskCode: 'PRN-TS',
    description: 'Thermal printer not feeding paper',
    dateStarted: '2026-12-02',
    timeStarted: '09:00',
    timeFinished: '',
    duration: 0,
    dateFinished: '',
    status: 'OPEN',
    location: 'Pasay Terminal',
    locationCode: 'PSY',
    workedBy: undefined,
    priority: 'High',
    messages: [],
  },
  {
    id: 'tkt-prog-1',
    ticketCode: 'T-2612-0002',
    company: 'Five Star Bus',
    companyCode: 'FSB',
    mode: 'REM',
    department: 'Dispatch',
    departmentCode: 'DSP',
    month: '2026-12',
    createdAt: '2026-12-02T10:15:00Z',
    requestor: 'Pedro Reyes',
    task: 'POS Network Issue',
    taskCode: 'PRN-TS',
    description: 'POS terminal cannot reach server',
    dateStarted: '2026-12-02',
    timeStarted: '10:15',
    timeFinished: '',
    duration: 0,
    dateFinished: '',
    status: 'PROG',
    location: 'Cubao Terminal',
    locationCode: 'CUB',
    workedBy: 'Nathaniel D. Esguerra',
    workedById: 'tech-1',
    assigned_tech_id: 'tech-1',
    priority: 'Medium',
    messages: [
      {
        id: 'm1',
        senderRole: 'employee',
        senderName: 'Pedro Reyes',
        message: 'Public status update: POS still offline',
        timestamp: '10:20 AM',
        isInternal: false,
      },
      {
        id: 'm2',
        senderRole: 'it',
        senderName: 'Nathaniel D. Esguerra',
        message: 'Internal IT diagnostic note: checking VLAN',
        timestamp: '10:22 AM',
        isInternal: true,
      },
    ],
  },
];

describe('Sub-sprint 3 F-D1: Supervisor Active Tickets & Read-Only Chat', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({
      currentUser: supervisorUser,
      activeView: 'tickets',
      tickets: sampleTickets,
      selectedTicketId: null,
      inspectedTicket: null,
      isInspectingTicket: false,
      inspectTicketError: null,
      fetchQueueApi: vi.fn().mockResolvedValue(undefined),
      fetchDictionaries: vi.fn().mockResolvedValue(undefined),
      fetchITMembers: vi.fn().mockResolvedValue(undefined),
      fetchTicketCommentsApi: vi.fn().mockResolvedValue(undefined),
      sendTicketMessageApi: vi.fn().mockResolvedValue(true),
      claimTicketApi: vi.fn().mockResolvedValue(true),
      updateTicketStatusApi: vi.fn().mockResolvedValue(true),
    } as Partial<ReturnType<typeof useAppStore.getState>>);
  });

  it('1. Grants supervisor full admin permissions, views, and operational ticket edit access', () => {
    expect(DEFAULT_ROLE_PERMISSIONS.supervisor).toContain('tickets:view');
    expect(DEFAULT_ROLE_PERMISSIONS.supervisor).toContain('tickets:claim');
    expect(ROLE_ALLOWED_VIEWS.supervisor).toContain('tickets');
    expect(getAllowedViewsForUser(supervisorUser)).toContain('tickets');
    expect(canEditTicket(supervisorUser, sampleTickets[0])).toBe(true);
    expect(canEditTicket(supervisorUser, sampleTickets[1])).toBe(false);
  });

  it('2. Sidebar displays Active Tickets and Workbench navigation items for supervisor', () => {
    render(<Sidebar />);
    expect(screen.getAllByText('Active Tickets').length).toBeGreaterThan(0);
    expect(screen.getAllByText('My Active Workbench').length).toBeGreaterThan(0);
  });

  it('3. TicketListsView renders operational controls for supervisor', () => {
    render(<TicketListsView />);
    expect(screen.getByText('T-2612-0001')).toBeTruthy();
    expect(screen.getByText('T-2612-0002')).toBeTruthy();
    expect(screen.getByText('Walk-in / Viber Intake')).toBeTruthy();
  });

  it('4. JobLogDrawer allows supervisor to post comments and access operational controls', () => {
    useAppStore.setState({ selectedTicketId: 'tkt-prog-1' });
    render(<JobLogDrawer />);

    expect(screen.getByText('Go to Active Workbench')).toBeTruthy();
    expect(screen.getByText('Mark as Resolved')).toBeTruthy();

    // Switch to Conversation tab
    const chatTab = screen.getByRole('button', { name: /Conversation|Live Chat/i });
    fireEvent.click(chatTab);

    // Public and internal messages are both visible and composer is enabled
    expect(screen.getByText('Public status update: POS still offline')).toBeTruthy();
    expect(screen.getByText('Internal IT diagnostic note: checking VLAN')).toBeTruthy();
    expect(screen.queryByTestId('chat-read-only-notice')).toBeNull();
    expect(screen.getByRole('button', { name: /^Send$/i })).toBeTruthy();
  });
});
