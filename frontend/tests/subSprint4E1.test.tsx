// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { KioskIntakeForm } from '../src/features/kiosk/components/KioskIntakeForm';
import { TicketSubmissionReceipt } from '../src/features/kiosk/components/TicketSubmissionReceipt';
import { EmployeeTicketDetails } from '../src/features/kiosk/components/EmployeeTicketDetails';
import { TicketListsView } from '../src/features/tickets/TicketListsView';
import { QuickIntakeModal } from '../src/components/tickets/QuickIntakeModal';
import { JobLogDrawerHeader } from '../src/components/tickets/drawer/JobLogDrawerHeader';
import { useAppStore } from '../src/store/useAppStore';
import { directoryApi, ticketsApi } from '../src/api/client';
import type { Ticket } from '../src/types/ticket';

vi.mock('../src/api/client', async () => {
  const actual = await vi.importActual<typeof import('../src/api/client')>('../src/api/client');
  return {
    ...actual,
    directoryApi: {
      ...actual.directoryApi,
      lookupEmployee: vi.fn(),
      previewCoworker: vi.fn(),
      listRequesters: vi.fn().mockResolvedValue([]),
      registerNonEmployeeRequester: vi.fn(),
    },
    ticketsApi: {
      ...actual.ticketsApi,
      submitPublicTicket: vi.fn(),
      quickIntake: vi.fn(),
      getQueue: vi.fn().mockResolvedValue([]),
    },
  };
});

const dictionaries = {
  companies: [{ id: 'comp-1', code: 'FSB', name: 'Five Star Bus' }],
  locations: [{ id: 'loc-1', code: 'PSY', name: 'Pasay Terminal' }],
  departments: [{ id: 'dept-1', code: 'OPS', name: 'Operations' }],
  tasks: [{ id: 'task-1', code: 'PRN-TS', name: 'Printer Issue' }],
  location_departments: [],
};

describe('Sub-sprint 4 F-E1: Requester & Reporter Identities', () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({
      isQuickIntakeOpen: true,
      serverDictionaries: dictionaries,
      tickets: [],
      toasts: [],
      fetchDictionaries: vi.fn().mockResolvedValue(undefined),
    });
  });

  it('1. Public Kiosk supports focal-person actual_requester_employee_id submission', async () => {
    vi.mocked(ticketsApi.submitPublicTicket).mockResolvedValueOnce({
      ticket_code: 'T-2612-1001',
      status: 'OPEN',
      created_at: '2026-12-03T03:00:00Z',
    });

    const res = await useAppStore.getState().submitTicketApi({
      employeeId: '1042',
      actualRequesterEmployeeId: '2099',
      taskCode: 'PRN-TS',
      description: 'Printer jam for Second Employee',
      matchToken: 'tok-123',
    });

    expect(res).not.toBeNull();
    expect(ticketsApi.submitPublicTicket).toHaveBeenCalledWith(
      expect.objectContaining({
        employee_id: '1042',
        actual_requester_employee_id: '2099',
        match_token: 'tok-123',
      }),
      expect.any(String)
    );

    const onToggle = vi.fn();
    const onBehalfChange = vi.fn();
    render(
      <KioskIntakeForm
        employeeId="1042"
        onEmployeeIdChange={vi.fn()}
        registeredEmail="emp@fivestar.com.ph"
        onRegisteredEmailChange={vi.fn()}
        isMatching={false}
        isMatched={true}
        matchError={null}
        cooldownSeconds={0}
        onContinueMatching={vi.fn()}
        employeeProfile={{
          fullName: 'Focal Person',
          company: 'Five Star Bus',
          location: 'Pasay Terminal',
          department: 'Operations',
        }}
        locationState={{
          status: 'idle',
          observationId: null,
          accuracy: null,
          capturedAt: null,
          message: '',
        }}
        onCaptureLocation={vi.fn()}
        activeHubName="Pasay Terminal"
        selectedTask="PRN-TS"
        onSelectTask={vi.fn()}
        description=""
        onDescriptionChange={vi.fn()}
        isReportingOnBehalf={true}
        onToggleReportingOnBehalf={onToggle}
        actualRequesterEmployeeId="2099"
        onActualRequesterEmployeeIdChange={onBehalfChange}
        isSubmitting={false}
        onSubmit={vi.fn()}
      />
    );

    expect(screen.getByText(/Reporting on behalf of another employee/i)).toBeTruthy();
    expect((screen.getByPlaceholderText(/Enter affected employee ID/i) as HTMLInputElement).value).toBe('2099');
  });

  it('2. QuickIntakeModal registers non-employee requester and submits with focal reporter_employee_id', async () => {
    vi.mocked(directoryApi.listRequesters).mockResolvedValue([]);
    vi.mocked(directoryApi.registerNonEmployeeRequester).mockResolvedValueOnce({
      id: 'req-ne-1',
      requester_type: 'nonemployee',
      employee_record_id: null,
      external_ref: 'VND-01',
      full_name: 'Alex Reyes',
      email: 'alex@vendor.com',
      company_id: 'comp-1',
      location_id: 'loc-1',
      department_id: 'dept-1',
      is_active: true,
    });
    vi.mocked(ticketsApi.quickIntake).mockResolvedValueOnce({
      id: 'tkt-ne-1',
      ticket_code: 'T-2612-2001',
      employee_id_number: null,
      requester_id: 'req-ne-1',
      reporter_employee_id: 'emp-1042',
      reporter_name: 'Juan Focal',
      company_id: 'comp-1',
      location_id: 'loc-1',
      department_id: 'dept-1',
      requester_name: 'Alex Reyes',
      task_code: 'PRN-TS',
      description: 'Vendor POS terminal offline at booth 3',
      mode: 'SITE',
      month: 'December 2026',
      date_started: '2026-12-03',
      time_started: '11:00',
      time_finished: null,
      date_finished: null,
      duration: null,
      status: 'OPEN',
      assigned_tech_id: null,
      user_confirmed_at: null,
      created_at: '2026-12-03T03:00:00Z',
    });

    render(<QuickIntakeModal />);

    fireEvent.click(screen.getByRole('button', { name: 'Non-Employee / Vendor' }));
    fireEvent.click(screen.getByRole('button', { name: /\+ Register Non-Employee/i }));

    fireEvent.change(screen.getByPlaceholderText(/Full name/i), {
      target: { value: 'Alex Reyes' },
    });
    fireEvent.change(screen.getByPlaceholderText(/External Ref/i), {
      target: { value: 'VND-01' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Non-Employee Profile' }));

    await waitFor(() => {
      expect(directoryApi.registerNonEmployeeRequester).toHaveBeenCalledWith({
        full_name: 'Alex Reyes',
        email: null,
        external_ref: 'VND-01',
        company_id: 'comp-1',
        location_id: 'loc-1',
        department_id: 'dept-1',
      });
    });

    fireEvent.change(screen.getByPlaceholderText(/If reported on behalf of requester/i), {
      target: { value: '1042' },
    });
    fireEvent.change(screen.getByPlaceholderText(/Describe the issue/i), {
      target: { value: 'Vendor POS terminal offline at booth 3' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Add Ticket to Queue' }));

    await waitFor(() => {
      expect(ticketsApi.quickIntake).toHaveBeenCalledWith({
        employee_id: undefined,
        requester_id: 'req-ne-1',
        reporter_employee_id: '1042',
        task_code: 'PRN-TS',
        description: 'Vendor POS terminal offline at booth 3',
        mode: 'REM',
      });
    });

    expect(screen.getByText(/Reported by Juan Focal/i)).toBeTruthy();
  });

  it('3. JobLogDrawerHeader displays Reported by attribution when reporter differs from requestor', () => {
    const ticket: Ticket = {
      id: 'tkt-3',
      ticketCode: 'T-2612-3001',
      company: 'Five Star Bus',
      companyCode: 'FSB',
      mode: 'SITE',
      department: 'Operations',
      departmentCode: 'OPS',
      month: 'December 2026',
      requestor: 'Alex Reyes',
      reporterName: 'Juan Focal',
      task: 'Printer Issue',
      taskCode: 'PRN-TS',
      description: 'Printer jam',
      dateStarted: '2026-12-03',
      timeStarted: '11:00',
      status: 'OPEN',
      location: 'Pasay Terminal',
      locationCode: 'PSY',
      priority: 'Medium',
      createdAt: '2026-12-03T03:00:00Z',
    };

    render(
      <JobLogDrawerHeader
        ticket={ticket}
        drawerTab="CHAT"
        messageCount={0}
        onSelectTab={vi.fn()}
        onCopyShareLink={vi.fn()}
        onClose={vi.fn()}
      />
    );

    expect(screen.getByText('Requestor: Alex Reyes')).toBeTruthy();
    expect(screen.getByText('Juan Focal')).toBeTruthy();
  });

  it('4. On-behalf-of submission uses coworker details, shows Verify Coworker card, and discloses reporter on receipt & details', async () => {
    vi.mocked(ticketsApi.submitPublicTicket).mockResolvedValueOnce({
      id: 'tkt-behalf-1',
      ticket_code: 'T-2612-8888',
      status: 'OPEN',
      created_at: '2026-12-11T01:45:00Z',
      requester_name: 'Second Employee',
      reporter_name: 'Maria Santos',
      employee_id_number: '2099',
      company_name: 'Five Star Bus',
      location_name: 'Cubao Terminal',
      department_name: 'Dispatch',
      task_name: 'Printer Issue',
    });

    const created = await useAppStore.getState().submitTicketApi({
      employeeId: '1042',
      actualRequesterEmployeeId: '2099',
      taskCode: 'PRN-TS',
      description: 'Printer jammed at booth 3',
      matchToken: 'tok-123',
      requestorName: 'Maria Santos',
      locationName: 'Pasay Terminal',
      departmentName: 'Operations',
    });

    expect(created).not.toBeNull();
    expect(created?.requestor).toBe('Second Employee');
    expect(created?.reporterName).toBe('Maria Santos');
    expect(created?.employeeId).toBe('2099');
    expect(created?.location).toBe('Cubao Terminal');

    render(
      <KioskIntakeForm
        employeeId="1042"
        onEmployeeIdChange={vi.fn()}
        registeredEmail="maria@fivestarbus.com"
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
        actualRequesterEmployeeId="2099"
        onActualRequesterEmployeeIdChange={vi.fn()}
        coworkerProfile={{
          employeeId: '2099',
          fullName: 'Second Employee',
          company: 'Five Star Bus',
          location: 'Cubao Terminal',
          department: 'Dispatch',
        }}
        onPreviewCoworker={vi.fn()}
        isSubmitting={false}
        onSubmit={vi.fn()}
      />
    );
    expect(screen.getByText(/Coworker Verified \(ID 2099\)/i)).toBeTruthy();
    expect(screen.getAllByText('Second Employee').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Cubao Terminal').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Dispatch')).toBeTruthy();
    cleanup();

    render(<TicketSubmissionReceipt ticket={created!} onReset={vi.fn()} onViewTickets={vi.fn()} />);
    expect(screen.getByText('Reported By:')).toBeTruthy();
    expect(screen.getByText('Maria Santos')).toBeTruthy();
    expect(screen.getByText('On Behalf Of:')).toBeTruthy();
    expect(screen.getByText(/Second Employee \(2099\)/i)).toBeTruthy();
    cleanup();

    render(<EmployeeTicketDetails ticket={created!} onBack={vi.fn()} />);
    expect(screen.getByText('Submitted On Behalf')).toBeTruthy();
    expect(screen.getByText('Requested On Behalf Of:')).toBeTruthy();
    expect(screen.getByText(/Second Employee \(2099\)/i)).toBeTruthy();
    expect(screen.getByText(/Reported by:/i)).toBeTruthy();
  });

  it('5. Supervisor fetches queue via fetchQueueApi and sees active PROG tickets in Active Repairs tab', async () => {
    vi.mocked(ticketsApi.getQueue).mockResolvedValueOnce([
      {
        id: 'sup-prog-1',
        ticket_code: 'T-2612-7777',
        company_id: 'comp-1',
        location_id: 'loc-1',
        department_id: 'dept-1',
        requester_name: 'Maria Santos',
        task_code: 'PRN-TS',
        description: 'Active team repair',
        mode: 'SITE',
        month: 'December 2026',
        date_started: '2026-12-11',
        date_finished: null,
        time_started: '09:00:00',
        time_finished: null,
        duration: null,
        status: 'PROG',
        assigned_tech_id: 'tech-1',
        technician_name: 'Nathaniel D. Esguerra',
        user_confirmed_at: null,
        created_at: '2026-12-11T01:00:00Z',
      } as any,
    ]);

    useAppStore.setState({
      currentUser: {
        id: 'sup-1',
        name: 'Supervisor User',
        email: 'sup@fivestar.ph',
        role: 'supervisor',
        title: 'Supervisor',
        avatar: 'SU',
      },
      tickets: [],
      queueFilter: 'MY_ACTIVE',
    });

    const ok = await useAppStore.getState().fetchQueueApi();
    expect(ok).toBe(true);
    expect(ticketsApi.getQueue).toHaveBeenCalledTimes(1);
    expect(useAppStore.getState().tickets).toHaveLength(1);

    render(<TicketListsView />);
    expect(screen.getAllByText('T-2612-7777').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('1 active')).toBeTruthy();
  });
});
