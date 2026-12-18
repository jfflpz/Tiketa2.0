// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { JobLogSheetView } from '../src/features/joblogs/JobLogSheetView';
import { useAppStore } from '../src/store/useAppStore';
import { adminApi, directoryApi, pastJobRequestsApi, ticketsApi, type DictionariesResponse, type EmployeeLookupResult, type PastJobRequestItem, type StaffTicketResponse } from '../src/api/client';

const dicts: DictionariesResponse = {
  companies: [{ id: 'comp-1', code: 'FS', name: 'Five Star Bus Co.' }],
  locations: [{ id: 'loc-psy', code: 'PSY', name: 'Pasay' }],
  departments: [{ id: 'dept-ops', code: 'OPS', name: 'Operations' }],
  tasks: [
    { id: 't1', code: 'PRN-TS', name: 'Printer Troubleshooting' },
    { id: 't2', code: 'NET-CFG', name: 'Network Config' },
  ],
  location_departments: [],
};

const emp: EmployeeLookupResult = {
  id: 'emp-uuid',
  employee_id: '1042',
  full_name: 'Maria Santos',
  email: 'maria@fivestar.com',
  company_id: 'comp-1',
  company_name: 'Five Star Bus Co.',
  location_id: 'loc-psy',
  location_name: 'Pasay',
  department_id: 'dept-ops',
  department_name: 'Operations',
  is_active: true,
};

const createdPastJob: StaffTicketResponse = {
  id: 'past-1',
  ticket_code: 'T-2612-7777',
  company_id: 'comp-1',
  location_id: 'loc-psy',
  department_id: 'dept-ops',
  site_location: 'Booth 2',
  requester_name: 'Maria Santos',
  employee_id_number: '1042',
  task_code: 'PRN-TS',
  description: 'Replaced ribbon outside system',
  resolution_notes: 'Tested print output',
  mode: 'SITE',
  status: 'CLSD',
  month: 'December 2026',
  date_started: '2026-12-10',
  date_finished: '2026-12-10',
  time_started: '09:00:00',
  time_finished: '09:45:00',
  duration: 0.75,
  assigned_tech_id: 'u-it-1',
  technician_name: 'IT Tech One',
  user_confirmed_at: null,
  created_at: '2026-12-16T08:00:00Z',
};

describe('Pilot Chunk 5 Frontend: Past IT Job Logs Modal', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    vi.spyOn(adminApi, 'getDictionaries').mockResolvedValue(dicts);
    vi.spyOn(ticketsApi, 'getHistory').mockResolvedValue([]);
    vi.spyOn(directoryApi, 'lookupEmployee').mockResolvedValue(emp);
    vi.spyOn(ticketsApi, 'createPastJobLog').mockResolvedValue(createdPastJob);
    vi.spyOn(pastJobRequestsApi, 'list').mockResolvedValue([]);
    vi.spyOn(pastJobRequestsApi, 'create').mockResolvedValue({
      id: 'pjr-1',
      employee_id: '1042',
      requester_name: 'Santos, Maria',
      location_id: 'loc-psy',
      location_name: 'Pasay',
      department_id: 'dept-ops',
      department_name: 'Operations',
      task_code: 'PRN-TS',
      task_name: 'Printer Troubleshooting',
      mode: 'SITE',
      assigned_tech_id: 'u-sup-1',
      technician_name: 'Supervisor One',
      description: 'Replaced ribbon outside system',
      status: 'pending',
      submitted_by_id: 'u-it-1',
      submitter_name: 'IT Tech One',
      created_at: '2026-12-18T00:00:00Z',
    });
    useAppStore.setState({
      currentUser: {
        id: 'u-admin-1',
        name: 'Admin One',
        username: 'admin1',
        email: 'admin1@fivestar.com',
        role: 'admin',
        title: 'IT Admin',
        avatar: 'AO',
      },
      tickets: [],
      serverDictionaries: dicts,
      itTeamMembers: [],
      fetchQueueApi: vi.fn().mockResolvedValue(undefined),
      invalidateHubSummaries: vi.fn(),
    });
  });

  it('opens Log Past Job modal, validates timestamps with live duration preview, and posts to /tickets/past-job', async () => {
    render(<JobLogSheetView />);

    fireEvent.click(screen.getByRole('button', { name: /Log Past Job/i }));
    expect(screen.getByRole('dialog')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Past Job Issue Category'), { target: { value: 'PRN-TS' } });
    fireEvent.change(screen.getByLabelText('Past Job Support Mode'), { target: { value: 'SITE' } });
    fireEvent.change(screen.getByPlaceholderText('e.g. 1042'), {
      target: { value: '1042' },
    });
    await screen.findByText(/Maria Santos • Pasay/);

    fireEvent.change(screen.getByLabelText('Past Job Date Started'), { target: { value: '2026-12-10' } });
    fireEvent.change(screen.getByLabelText('Past Job Time Started'), { target: { value: '09:00:00' } });
    fireEvent.change(screen.getByLabelText('Past Job Date Finished'), { target: { value: '2026-12-10' } });
    fireEvent.change(screen.getByLabelText('Past Job Time Finished'), { target: { value: '09:45:00' } });

    expect(screen.getByTestId('past-job-duration-preview').textContent).toBe('45m');

    // Finish earlier than start blocks submit and shows validation feedback
    fireEvent.change(screen.getByLabelText('Past Job Time Finished'), { target: { value: '08:30:00' } });
    expect(screen.getByTestId('past-job-duration-preview').textContent).toMatch(/Finish must be after start/i);
    expect((screen.getByRole('button', { name: 'Save Past Job Log' }) as HTMLButtonElement).disabled).toBe(true);

    // Restore valid finish time and submit
    fireEvent.change(screen.getByLabelText('Past Job Time Finished'), { target: { value: '09:45:00' } });
    fireEvent.change(screen.getByPlaceholderText(/Dispatch Window 2/i), { target: { value: 'Booth 2' } });
    fireEvent.change(screen.getByPlaceholderText(/Describe the reported problem/i), {
      target: { value: 'Replaced ribbon outside system' },
    });
    fireEvent.change(screen.getByPlaceholderText(/Summary of the fix performed/i), {
      target: { value: 'Tested print output' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Save Past Job Log' }));

    await waitFor(() => {
      expect(ticketsApi.createPastJobLog).toHaveBeenCalledWith(
        expect.objectContaining({
          employee_id: '1042',
          task_code: 'PRN-TS',
          mode: 'SITE',
          site_location: 'Booth 2',
          date_started: '2026-12-10',
          time_started: '09:00:00',
          date_finished: '2026-12-10',
          time_finished: '09:45:00',
          description: 'Replaced ribbon outside system',
          resolution_notes: 'Tested print output',
        })
      );
    });
  });

  it('allows saving with all fields left blank as an optional placeholder and excludes supervisors from worker dropdown', async () => {
    render(<JobLogSheetView />);
    fireEvent.click(screen.getByRole('button', { name: /Log Past Job/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Save Past Job Log' }));
    await waitFor(() => {
      expect(ticketsApi.createPastJobLog).toHaveBeenCalledWith({
        assigned_tech_id: 'u-admin-1',
      });
    });

    // Switch to supervisor actor with mixed team members -> supervisors excluded from Worked By dropdown
    cleanup();
    useAppStore.setState({
      currentUser: {
        id: 'u-sup-1',
        name: 'Supervisor One',
        username: 'sup1',
        email: 'sup1@fivestar.com',
        role: 'supervisor',
        title: 'IT Supervisor',
        avatar: 'SO',
      },
      itTeamMembers: [
        { id: 'u-sup-2', name: 'Other Supervisor', systemRole: 'supervisor', role: 'Field Technician', department: 'IT', primaryLocation: 'Pasay', email: 's2@fs.com', avatar: 'OS', is_active: true },
        { id: 'u-it-1', name: 'Carlos Tech', systemRole: 'it', role: 'Field Technician', department: 'IT', primaryLocation: 'Pasay', email: 'it@fs.com', avatar: 'CT', is_active: true },
        { id: 'u-int-1', name: 'Pat Intern', systemRole: 'intern', role: 'Intern', department: 'IT', primaryLocation: 'Pasay', email: 'in@fs.com', avatar: 'PI', is_active: true },
        { id: 'u-admin-1', name: 'Admin One', systemRole: 'admin', role: 'System Administrator', department: 'IT', primaryLocation: 'Pasay', email: 'ad@fs.com', avatar: 'AO', is_active: true },
      ] as any,
    });
    render(<JobLogSheetView />);
    fireEvent.click(screen.getByRole('button', { name: /Log Past Job/i }));
    const workerSelect = screen.getByLabelText('Past Job Worked By') as HTMLSelectElement;
    const labels = Array.from(workerSelect.options).map((o) => o.text);
    expect(labels.some((t) => t.includes('Supervisor One'))).toBe(false);
    expect(labels.some((t) => t.includes('Other Supervisor'))).toBe(false);
    expect(labels.some((t) => t.includes('Carlos Tech'))).toBe(true);
    expect(labels.some((t) => t.includes('Pat Intern'))).toBe(true);
    expect(labels.some((t) => t.includes('Admin One'))).toBe(true);
  });

  it('routes IT Support Log Past Job submissions into validation queue and lets Supervisor approve', async () => {
    useAppStore.setState({
      currentUser: {
        id: 'u-it-1',
        name: 'IT Tech One',
        username: 'tech1',
        email: 'tech1@fivestar.com',
        role: 'it',
        title: 'IT Support',
        avatar: 'IT',
      },
    });
    render(<JobLogSheetView />);
    fireEvent.click(screen.getByRole('button', { name: /Log Past Job/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Save Past Job Log' }));
    await waitFor(() => {
      expect(pastJobRequestsApi.create).toHaveBeenCalled();
    });
    expect(ticketsApi.createPastJobLog).not.toHaveBeenCalled();

    cleanup();
    const pendingItem: PastJobRequestItem = {
      id: 'pjr-pending-1',
      requester_name: 'Santos, Maria',
      location_name: 'Pasay',
      department_name: 'Operations',
      task_code: 'PRN-TS',
      task_name: 'Printer Troubleshooting',
      description: 'Backfill print fix',
      status: 'pending',
      submitted_by_id: 'u-it-1',
      submitter_name: 'IT Tech One',
      technician_name: 'IT Tech One',
      date_started: '2026-12-16',
      created_at: '2026-12-18T00:00:00Z',
    };
    vi.spyOn(pastJobRequestsApi, 'list').mockResolvedValue([pendingItem]);
    const approveSpy = vi.spyOn(pastJobRequestsApi, 'approve').mockResolvedValue({
      ...pendingItem,
      status: 'approved',
      approved_ticket_id: 'past-1',
      approved_ticket_code: 'T-2612-7777',
    });
    useAppStore.setState({
      currentUser: {
        id: 'u-sup-1',
        name: 'Supervisor One',
        username: 'sup1',
        email: 'sup1@fivestar.com',
        role: 'supervisor',
        title: 'IT Supervisor',
        avatar: 'SO',
      },
    });
    render(<JobLogSheetView />);
    await screen.findByText(/Pending Past Job Validations/i);
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => {
      expect(approveSpy).toHaveBeenCalledWith('pjr-pending-1');
    });
  });

  it('hides Log Past Job button for intern role', async () => {
    useAppStore.setState({
      currentUser: {
        id: 'u-intern',
        name: 'Intern User',
        username: 'intern1',
        email: 'intern@fivestar.com',
        role: 'intern',
        title: 'IT Intern',
        avatar: 'IN',
      },
    });
    render(<JobLogSheetView />);
    expect(screen.queryByRole('button', { name: /Log Past Job/i })).toBeNull();
  });
});
