// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { JobLogSheetView } from '../src/features/joblogs/JobLogSheetView';
import { useAppStore } from '../src/store/useAppStore';
import { adminApi, directoryApi, ticketsApi, type DictionariesResponse, type EmployeeLookupResult, type StaffTicketResponse } from '../src/api/client';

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

  it('allows saving with all fields left blank as an optional placeholder', async () => {
    render(<JobLogSheetView />);
    fireEvent.click(screen.getByRole('button', { name: /Log Past Job/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Save Past Job Log' }));
    await waitFor(() => {
      expect(ticketsApi.createPastJobLog).toHaveBeenCalledWith({});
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
