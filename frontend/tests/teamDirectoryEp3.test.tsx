// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { TeamAdministrationView } from '../src/features/team/TeamAdministrationView';
import { AddEmployeeModal } from '../src/features/team/components/AddEmployeeModal';
import { useAppStore } from '../src/store/useAppStore';
import { adminApi, directoryApi } from '../src/api/client';

vi.mock('../src/api/client', async () => {
    const actual = await vi.importActual<typeof import('../src/api/client')>('../src/api/client');
    return {
    ...actual,
    adminApi: {
        ...actual.adminApi,
        getDictionaries: vi.fn(),
        getUsers: vi.fn().mockResolvedValue([]),
        getEmployees: vi.fn().mockResolvedValue([]),
        promoteRequester: vi.fn(),
    },
    directoryApi: {
        ...actual.directoryApi,
        getIncompleteSummary: vi.fn().mockResolvedValue({
          missing_email_employees: 1,
          missing_email_requesters: 0,
          unlinked_tickets: 1,
          unpromoted_nonemployees: 1,
        }),
        listIncompleteEmails: vi.fn().mockResolvedValue([]),
        listRequesters: vi.fn().mockResolvedValue([]),
    },
    accountRequestsApi: {
        ...actual.accountRequestsApi,
        list: vi.fn().mockResolvedValue([]),
    },
    };
});

const dictionaries = {
    companies: [{ id: 'comp-1', code: 'FSB', name: 'Five Star Bus' }],
    locations: [{ id: 'loc-1', code: 'PSY', name: 'Pasay Terminal' }],
    departments: [{ id: 'dept-1', code: 'OPS', name: 'Operations' }],
    tasks: [],
    location_departments: [{ location_id: 'loc-1', department_id: 'dept-1' }],
};

describe('EP3 F-R3: Directory Missing Email, Non-Employees & Promotion', () => {
    afterEach(() => {
    cleanup();
    });

    beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(adminApi.getDictionaries).mockResolvedValue(dictionaries);
    vi.mocked(adminApi.getEmployees).mockResolvedValue([
        {
        id: 'emp-1',
        employee_id: '1042',
        full_name: 'Maria Santos',
        email: 'maria@fivestarbus.com',
        company_id: 'comp-1',
        company_name: 'Five Star Bus',
        location_id: 'loc-1',
        location_name: 'Pasay Terminal',
        department_id: 'dept-1',
        department_name: 'Operations',
        is_active: true,
        },
        {
        id: 'emp-2',
        employee_id: '5501',
        full_name: 'Driver No Email',
        email: null,
        company_id: 'comp-1',
        company_name: 'Five Star Bus',
        location_id: 'loc-1',
        location_name: 'Pasay Terminal',
        department_id: 'dept-1',
        department_name: 'Operations',
        is_active: true,
        },
    ]);
    vi.mocked(directoryApi.listRequesters).mockResolvedValue([
        {
        id: 'req-ne-1',
        requester_type: 'nonemployee',
        employee_record_id: null,
        external_ref: 'NE-0001',
        full_name: 'Part Time Helper',
        email: null,
        company_id: 'comp-1',
        location_id: 'loc-1',
        department_id: 'dept-1',
        is_active: true,
        },
    ]);

    useAppStore.setState({
        currentUser: {
        id: 'admin-1',
        email: 'admin@fivestarbus.com',
        full_name: 'Admin User',
        role: 'admin',
        } as any,
        serverDictionaries: dictionaries,
        itTeamMembers: [],
        verifiedEmployeesList: [],
        nonEmployeesList: [],
        tickets: [],
        toasts: [],
        fetchQueueApi: vi.fn().mockResolvedValue(undefined),
    });
    });

    it('allows creating an employee with blank email (submits null)', async () => {
    const onSubmit = vi.fn().mockResolvedValue(true);
    const onClose = vi.fn();

    render(<AddEmployeeModal isOpen onClose={onClose} onSubmit={onSubmit} />);

    fireEvent.change(screen.getByPlaceholderText(/e\.g\. 1042/i), { target: { value: '7701' } });
    fireEvent.change(screen.getByPlaceholderText(/Elena R\. Bautista/i), { target: { value: 'Crew Member' } });
    fireEvent.submit(screen.getByRole('button', { name: /Save Profile/i }).closest('form')!);

    await waitFor(() => {
        expect(onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({
            employee_id: '7701',
            full_name: 'Crew Member',
            email: null,
        })
        );
    });
    });

    it('renders Missing email pill and filters employees with missing emails', async () => {
    render(<TeamAdministrationView />);

    await waitFor(() => {
        expect(screen.getByText(/Verified Employee Profiles \(2\)/i)).toBeTruthy();
    });

    fireEvent.click(screen.getByText(/Verified Employee Profiles \(2\)/i));

    expect(screen.getByText('Maria Santos')).toBeTruthy();
    expect(screen.getByText('Driver No Email')).toBeTruthy();
    expect(screen.getByText('Missing email')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Missing Email Only \(1\)/i }));

    expect(screen.queryByText('Maria Santos')).toBeNull();
    expect(screen.getByText('Driver No Email')).toBeTruthy();
    });

    it('allows Admin to promote an NE requester and restricts non-admin supervisors', async () => {
    vi.mocked(adminApi.promoteRequester).mockResolvedValue({
        requester: {
        id: 'req-ne-1',
        requester_type: 'employee',
        employee_record_id: 'emp-new',
        external_ref: 'NE-0001',
        full_name: 'Part Time Helper',
        email: null,
        company_id: 'comp-1',
        location_id: 'loc-1',
        department_id: 'dept-1',
        is_active: true,
        },
        employee_id_number: '2048',
        backfilled_tickets: 2,
    });

    const { rerender } = render(<TeamAdministrationView />);

    await waitFor(() => {
        expect(screen.getByText(/Non-Employees \(NE\) \(1\)/i)).toBeTruthy();
    });

    fireEvent.click(screen.getByText(/Non-Employees \(NE\) \(1\)/i));
    fireEvent.click(screen.getByRole('button', { name: /Promote to Employee/i }));

    fireEvent.change(screen.getByPlaceholderText(/e\.g\. 2048/i), { target: { value: '002048' } });
    fireEvent.click(screen.getByRole('button', { name: /Promote to Regular Employee/i }));

    await waitFor(() => {
        expect(adminApi.promoteRequester).toHaveBeenCalledWith(
        'req-ne-1',
        expect.objectContaining({
            employee_id: '002048',
            full_name: 'Part Time Helper',
        })
        );
    });

    useAppStore.setState({
        currentUser: {
        id: 'sup-1',
        email: 'sup@fivestarbus.com',
        full_name: 'Supervisor User',
        role: 'supervisor',
        } as any,
    });
    rerender(<TeamAdministrationView />);

    expect(screen.queryByRole('button', { name: /Promote to Employee/i })).toBeNull();
    expect(screen.getByText('Admin only')).toBeTruthy();
    });

    it('paginates fetchEmployees beyond 200 records and renders warning banner in TeamAdministrationView', async () => {
    const page1 = Array.from({ length: 200 }, (_, i) => ({
      id: `emp-${i}`,
      employee_id: String(1000 + i),
      full_name: `Employee ${i}`,
      email: null,
      company_id: 'comp-1',
      company_name: 'Five Star Bus',
      location_id: 'loc-1',
      location_name: 'Pasay Terminal',
      department_id: 'dept-1',
      department_name: 'Operations',
      is_active: true,
    }));
    const page2 = [
      {
        id: 'emp-201',
        employee_id: '1201',
        full_name: 'Employee Beyond 200',
        email: null,
        company_id: 'comp-1',
        company_name: 'Five Star Bus',
        location_id: 'loc-1',
        location_name: 'Pasay Terminal',
        department_id: 'dept-1',
        department_name: 'Operations',
        is_active: true,
      },
    ];
    vi.mocked(adminApi.getEmployees)
      .mockResolvedValueOnce(page1)
      .mockResolvedValueOnce(page2);

    render(<TeamAdministrationView />);

    await waitFor(() => {
      expect(screen.getByText(/Verified Employee Profiles \(201\)/i)).toBeTruthy();
    });
    expect(screen.getByRole('region', { name: /Incomplete credentials warning/i })).toBeTruthy();
    });
});