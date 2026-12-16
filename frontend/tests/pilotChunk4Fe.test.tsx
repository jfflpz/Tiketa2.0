// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { QuickIntakeModal } from '../src/components/tickets/QuickIntakeModal';
import { ToastContainer } from '../src/components/common/ToastContainer';
import { JobLogDrawerRecordForm } from '../src/components/tickets/drawer/JobLogDrawerRecordForm';
import { KioskTrackLookupTab } from '../src/features/kiosk/components/KioskTrackLookupTab';
import { useAppStore } from '../src/store/useAppStore';
import { adminApi, directoryApi, ticketsApi, type DictionariesResponse, type RequesterItem, type StaffTicketResponse } from '../src/api/client';
import type { Ticket } from '../src/types/ticket';

const dictionaries: DictionariesResponse = {
  companies: [{ id: 'comp-1', code: 'FS', name: 'Five Star Bus Co.' }],
  locations: [
    { id: 'loc-psy', code: 'PSY', name: 'Pasay' },
    { id: 'loc-cma', code: 'CMA', name: 'Cubao Maya' },
  ],
  departments: [
    { id: 'dept-ops', code: 'OPS', name: 'Operations' },
    { id: 'dept-na', code: 'NA', name: 'N/A' },
  ],
  tasks: [{ id: '', code: 'PRN-TS', name: 'Printer troubleshooting' }],
  location_departments: [
    { location_id: 'loc-psy', department_id: 'dept-ops' },
    { location_id: 'loc-cma', department_id: 'dept-ops' },
  ],
};

const nonEmployee: RequesterItem = {
  id: 'req-ne-1',
  requester_type: 'nonemployee',
  external_ref: 'NE-0001',
  full_name: 'External Technician',
  email: null,
  company_id: 'comp-1',
  location_id: 'loc-psy',
  department_id: 'dept-ops',
  is_active: true,
};

const savedTicket: StaffTicketResponse = {
  id: 't-ne-1',
  ticket_code: 'T-2612-0099',
  company_id: 'comp-1',
  location_id: 'loc-cma',
  department_id: 'dept-na',
  site_location: 'Booth 7 Window',
  requester_name: 'External Technician',
  task_code: 'PRN-TS',
  description: '',
  mode: 'REM',
  status: 'OPEN',
  month: 'December 2026',
  date_started: '2026-12-16',
  date_finished: null,
  time_started: null,
  time_finished: null,
  duration: null,
  assigned_tech_id: null,
  user_confirmed_at: null,
  created_at: '2026-12-16T08:00:00Z',
};

describe('Pilot Chunk 4 Frontend: Non-Employee Scope + N/A & Site Location', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    vi.spyOn(adminApi, 'getDictionaries').mockResolvedValue(dictionaries);
    vi.spyOn(directoryApi, 'listRequesters').mockResolvedValue([nonEmployee]);
    vi.spyOn(ticketsApi, 'quickIntake').mockResolvedValue(savedTicket);
    vi.spyOn(ticketsApi, 'updateServiceRecord').mockResolvedValue(savedTicket);
    useAppStore.setState({
      isQuickIntakeOpen: true,
      tickets: [],
      toasts: [],
      serverDictionaries: dictionaries,
      fetchQueueApi: vi.fn().mockResolvedValue(undefined),
      fetchInspectedTicketApi: vi.fn().mockResolvedValue(undefined),
      currentUser: {
        id: 'u-1',
        name: 'Tech One',
        username: 'tech1',
        email: 'tech1@fivestar.com',
        role: 'admin',
        title: 'Admin',
        avatar: 'TO',
      },
    });
  });

  it('allows overriding Terminal Hub & Department (including N/A) for Non-Employee and sends site_location', async () => {
    render(<><QuickIntakeModal /><ToastContainer /></>);

    fireEvent.click(screen.getByRole('button', { name: 'Non-Employee / Vendor' }));
    await waitFor(() => {
      const sel = screen.getByLabelText('Non-employee requester') as HTMLSelectElement;
      expect(Array.from(sel.options).some((o) => o.value === nonEmployee.id)).toBe(true);
    });

    fireEvent.change(screen.getByLabelText('Non-employee requester'), {
      target: { value: nonEmployee.id },
    });

    const locSelect = screen.getByLabelText('Ticket Terminal Hub') as HTMLSelectElement;
    const deptSelect = screen.getByLabelText('Ticket Department') as HTMLSelectElement;
    expect(locSelect.value).toBe('loc-psy');
    expect(Array.from(deptSelect.options).some((o) => o.value === 'dept-na')).toBe(true);

    fireEvent.change(locSelect, { target: { value: 'loc-cma' } });
    fireEvent.change(deptSelect, { target: { value: 'dept-na' } });

    fireEvent.change(screen.getByPlaceholderText(/Dispatch Window 2/i), {
      target: { value: 'Booth 7 Window' },
    });

    fireEvent.submit(screen.getByRole('button', { name: 'Add Ticket to Queue' }).closest('form')!);

    await waitFor(() => {
      expect(ticketsApi.quickIntake).toHaveBeenCalledWith(
        expect.objectContaining({
          requester_id: nonEmployee.id,
          location_id: 'loc-cma',
          department_id: 'dept-na',
          site_location: 'Booth 7 Window',
        })
      );
    });
  });

  it('displays and edits Specific Site / Area in JobLogDrawerRecordForm and shows siteLocation in KioskTrackLookupTab', async () => {
    const ticket: Ticket = {
      id: 't-1',
      ticketCode: 'T-2612-0010',
      company: 'Five Star Bus Co.',
      companyCode: 'FS',
      companyId: 'comp-1',
      mode: 'SITE',
      department: 'Operations',
      departmentCode: 'OPS',
      departmentId: 'dept-ops',
      requestor: 'Juan',
      task: 'Printer troubleshooting',
      taskCode: 'PRN-TS',
      description: 'Printer offline',
      month: 'December 2026',
      dateStarted: '2026-12-16',
      timeStarted: '09:00:00',
      status: 'OPEN',
      location: 'Pasay',
      locationCode: 'PSY',
      locationId: 'loc-psy',
      siteLocation: 'Gate 3 Dispatch',
      priority: 'Medium',
      createdAt: '2026-12-16T01:00:00Z',
    };

    render(
      <JobLogDrawerRecordForm
        ticket={ticket}
        isAdmin={true}
        itTeamMembers={[]}
        onAssignTicket={vi.fn()}
      />
    );

    expect(screen.getByText('Gate 3 Dispatch')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Record' }));

    fireEvent.change(screen.getByLabelText('Specific Site / Area'), {
      target: { value: 'Cashier Window 1' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Save' }));

    await waitFor(() => {
      expect(ticketsApi.updateServiceRecord).toHaveBeenCalledWith(
        't-1',
        expect.objectContaining({
          site_location: 'Cashier Window 1',
        })
      );
    });

    cleanup();
    useAppStore.setState({
      trackTicketApi: vi.fn().mockResolvedValue(ticket),
    });
    render(<KioskTrackLookupTab initialCode={ticket.ticketCode} />);
    await screen.findByText('T-2612-0010');
    // Pilot #19: Specific site location & details stay private on unverified Track Code lookup
    expect(screen.queryByText(/Site: Gate 3 Dispatch/)).toBeNull();
    expect(screen.getByText(/Ticket details are private/i)).toBeTruthy();
  });
});
