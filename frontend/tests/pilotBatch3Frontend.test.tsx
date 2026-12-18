// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { PastJobLogModal } from '../src/components/tickets/PastJobLogModal';
import { EmployeeDirectoryView } from '../src/features/team/EmployeeDirectoryView';
import { PendingApprovalsQueue } from '../src/features/team/components/PendingApprovalsQueue';
import { ScheduleVisitModal } from '../src/features/calendar/components/ScheduleVisitModal';
import { SharedCalendarView } from '../src/features/calendar/SharedCalendarView';
import { DeptDemandTable } from '../src/features/reports/components/tables/DeptDemandTable';
import { mapDeptDemandRows } from '../src/features/reports/utils/reportMappers';
import { useAppStore } from '../src/store/useAppStore';
import {
  accountRequestsApi,
  calendarApi,
  directoryApi,
  employeeRequestsApi,
  pastJobRequestsApi,
  ticketsApi,
} from '../src/api/client';
import { getManilaDateIso } from '../src/utils/manilaDate';

const dicts = {
  companies: [{ id: 'comp-1', code: 'FS', name: 'Five Star Bus' }],
  locations: [{ id: 'loc-1', code: 'PSY', name: 'Pasay Terminal' }],
  departments: [
    { id: 'dept-1', code: 'OPS', name: 'Operations' },
    { id: 'dept-na', code: 'N/A', name: 'N/A' },
  ],
  location_departments: [
    { location_id: 'loc-1', department_id: 'dept-1' },
    { location_id: 'loc-1', department_id: 'dept-na' },
  ],
  tasks: [{ id: 't-1', code: 'PRN-TS', name: 'Printer Troubleshoot' }],
};

describe('Pilot Batch 3 Frontend (#18-#22)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useAppStore.setState({
      currentUser: {
        id: 'tech-1',
        name: 'Tech User',
        email: 'tech@fivestar.com',
        role: 'it',
        title: 'Junior IT Analyst',
        avatar: 'TU',
      },
      serverDictionaries: dicts,
      verifiedEmployeesList: [],
      itTeamMembers: [],
      toasts: [],
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('#18 & #22: PastJobLogModal allows unmatched ID + Name field and blocks future dates', async () => {
    vi.spyOn(directoryApi, 'lookupEmployee').mockRejectedValue(new Error('404'));
    const directSpy = vi.spyOn(ticketsApi, 'createPastJobLog');
    const createSpy = vi.spyOn(pastJobRequestsApi, 'create').mockResolvedValue({
      id: 'pjr-new',
      requester_name: 'Cruz, Walk-in Driver',
      location_name: 'Pasay Terminal',
      department_name: 'N/A',
      task_name: '',
      description: '',
      status: 'pending',
      submitted_by_id: 'tech-1',
      created_at: '2026-12-18T00:00:00Z',
    });

    render(<PastJobLogModal isOpen={true} onClose={vi.fn()} onCreated={vi.fn()} />);

    const today = getManilaDateIso(0);
    const future = getManilaDateIso(2);

    const startInput = screen.getByLabelText('Past Job Date Started') as HTMLInputElement;
    const finishInput = screen.getByLabelText('Past Job Date Finished') as HTMLInputElement;
    expect(startInput.max).toBe(today);
    expect(finishInput.max).toBe(today);

    // Future date rejected cleanly (#22)
    fireEvent.change(startInput, { target: { value: future } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Past Job Log' }));
    await screen.findByText(/cannot be in the future/i);
    expect(createSpy).not.toHaveBeenCalled();

    // Valid past date + unmatched ID + custom Name (#18)
    fireEvent.change(startInput, { target: { value: today } });
    fireEvent.change(screen.getByPlaceholderText('e.g. 1042'), { target: { value: '998877' } });
    fireEvent.change(screen.getByLabelText('Past Job Requester Name'), {
      target: { value: 'Walk-in Driver Cruz' },
    });
    fireEvent.change(screen.getByLabelText('Past Job Terminal Hub'), {
      target: { value: 'loc-1' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Save Past Job Log' }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          employee_id: '998877',
          requester_name: 'Cruz, Walk-in Driver',
          location_id: 'loc-1',
        })
      );
    });
    expect(directSpy).not.toHaveBeenCalled();
  });

  it('#20: IT Support proposes employee profile cleanly in EmployeeDirectoryView and Admin validates in PendingApprovalsQueue', async () => {
    vi.spyOn(directoryApi, 'getStaffEmployees').mockResolvedValue([]);
    vi.spyOn(employeeRequestsApi, 'list').mockResolvedValue([]);
    const empPropSpy = vi.spyOn(employeeRequestsApi, 'create').mockResolvedValue({
      id: 'emp-req-1',
      employee_id: '3055',
      full_name: 'Elena Bautista',
      email: 'elena@fivestar.com',
      company_id: 'comp-1',
      company_name: 'Five Star Bus',
      location_id: 'loc-1',
      location_name: 'Pasay Terminal',
      department_id: 'dept-1',
      department_name: 'Operations',
      status: 'pending',
      requested_by_id: 'tech-1',
      requester_name: 'Tech User',
      created_at: new Date().toISOString(),
    });

    render(<EmployeeDirectoryView />);

    fireEvent.click(await screen.findByRole('button', { name: /Propose Employee Profile/i }));
    fireEvent.change(screen.getByPlaceholderText('e.g. 1042'), { target: { value: '3055' } });
    fireEvent.change(screen.getByPlaceholderText(/Bautista, Elena R\./i), {
      target: { value: 'Elena Bautista' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Submit for Validation/i }));

    await waitFor(() => {
      expect(empPropSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          employee_id: '3055',
          full_name: 'Bautista, Elena',
        })
      );
    });

    // Admin validates the pending proposal inside PendingApprovalsQueue
    cleanup();
    useAppStore.setState({
      currentUser: {
        id: 'admin-1',
        name: 'System Admin',
        email: 'admin@fivestar.com',
        role: 'admin',
        title: 'Admin',
        avatar: 'SA',
      },
    });
    vi.spyOn(accountRequestsApi, 'list').mockResolvedValue([]);
    vi.spyOn(employeeRequestsApi, 'list').mockResolvedValue([
      {
        id: 'emp-req-1',
        employee_id: '3055',
        full_name: 'Elena Bautista',
        email: null,
        company_id: 'comp-1',
        company_name: 'Five Star Bus',
        location_id: 'loc-1',
        location_name: 'Pasay Terminal',
        department_id: 'dept-1',
        department_name: 'Operations',
        status: 'pending',
        requested_by_id: 'tech-1',
        requester_name: 'Tech User',
        created_at: new Date().toISOString(),
      },
    ]);
    vi.spyOn(directoryApi, 'lookupEmployee').mockResolvedValue([] as any);
    const approveSpy = vi.spyOn(employeeRequestsApi, 'approve').mockResolvedValue({
      id: 'emp-req-1',
      employee_id: '3055',
      full_name: 'Elena Bautista',
      email: null,
      company_id: 'comp-1',
      company_name: 'Five Star Bus',
      location_id: 'loc-1',
      location_name: 'Pasay Terminal',
      department_id: 'dept-1',
      department_name: 'Operations',
      status: 'approved',
      requested_by_id: 'tech-1',
      approved_employee_id: 'emp-uuid-1',
      created_at: new Date().toISOString(),
    });

    render(<PendingApprovalsQueue />);
    const approveBtn = await screen.findByRole('button', { name: /Validate & Approve/i });
    fireEvent.click(approveBtn);

    await waitFor(() => {
      expect(approveSpy).toHaveBeenCalledWith('emp-req-1');
    });
  });

  it('#21: ScheduleVisitModal & SharedCalendarView block selecting or creating past dates', async () => {
    const yesterday = getManilaDateIso(-1);
    const today = getManilaDateIso(0);
    const onCreate = vi.fn().mockResolvedValue(true);

    render(
      <ScheduleVisitModal
        isOpen={true}
        editingSchedule={null}
        initialDate={today}
        staffList={[
          {
            id: 'tech-1',
            full_name: 'Tech User',
            role: 'it',
            staff_title: 'Junior IT Analyst',
            location_id: 'loc-1',
            availability_status: 'available',
            availability_note: null,
            availability_updated_at: null,
            availability_updated_by_id: null,
            availability_updated_by_name: null,
          },
        ]}
        onClose={vi.fn()}
        onCreate={onCreate}
        onUpdate={vi.fn()}
      />
    );

    const schedInput = screen.getByLabelText('Scheduled Date *') as HTMLInputElement;
    expect(schedInput.min).toBe(today);

    fireEvent.change(schedInput, { target: { value: yesterday } });
    fireEvent.change(screen.getByLabelText(/Detailed Reason for Site Visit/i), {
      target: { value: 'Checking hardware at counter booth' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Schedule & Create Ticket' }));

    await screen.findByText(/Scheduled date cannot be in the past/i);
    expect(onCreate).not.toHaveBeenCalled();

    // SharedCalendarView hides '+' button on past days
    cleanup();
    useAppStore.setState({
      currentUser: {
        id: 'sup-1',
        name: 'Supervisor',
        email: 'sup@fivestar.com',
        role: 'supervisor',
        title: 'Supervisor',
        avatar: 'SV',
      },
    });
    vi.spyOn(calendarApi, 'getCalendar').mockResolvedValue({
      date_from: getManilaDateIso(-7),
      date_to: getManilaDateIso(14),
      undated_count: 0,
      assignments: [],
      staff: [],
      schedules: [],
    });
    vi.spyOn(calendarApi, 'listRescheduleRequests').mockResolvedValue([]);

    render(<SharedCalendarView />);
    await waitFor(() => expect(calendarApi.getCalendar).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: `Schedule visit on ${yesterday}` })).toBeNull();
    expect(screen.getByRole('button', { name: `Schedule visit on ${today}` })).toBeTruthy();
  });

  it('#23: mapDeptDemandRows & DeptDemandTable sort departments by top request volume descending instead of alphabetically', () => {
    const mapped = mapDeptDemandRows([
      {
        company: 'Five Star Bus Co.',
        department: 'Accounting',
        location: 'Pasay',
        total_tickets: 2,
        total_hours: 1.0,
        top_requester: 'Ana',
        primary_issue: 'PRN-TS',
      },
      {
        company: 'Five Star Bus Co.',
        department: 'Operations',
        location: 'Cubao',
        total_tickets: 14,
        total_hours: 6.5,
        top_requester: 'Juan',
        primary_issue: 'NET-CFG',
      },
      {
        company: 'Five Star Bus Co.',
        department: 'Cash Management',
        location: 'Pasay',
        total_tickets: 7,
        total_hours: 3.0,
        top_requester: 'Rosa',
        primary_issue: 'POS-ERR',
      },
    ]);

    expect(mapped.map((r) => r.department)).toEqual([
      'Operations',
      'Cash Management',
      'Accounting',
    ]);

    render(<DeptDemandTable data={mapped} />);
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows[0].textContent).toContain('Operations');
    expect(rows[1].textContent).toContain('Cash Management');
    expect(rows[2].textContent).toContain('Accounting');
  });
});
