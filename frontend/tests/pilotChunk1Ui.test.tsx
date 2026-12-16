import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { formatDurationCompact } from '../src/utils/timeFormat';
import { VerifiedEmployeeTable } from '../src/features/team/components/VerifiedEmployeeTable';
import { EditEmployeeModal } from '../src/features/team/components/EditEmployeeModal';
import { TicketDelegationsPanel } from '../src/components/tickets/TicketDelegationsPanel';
import { useAppStore } from '../src/store/useAppStore';
import { directoryApi } from '../src/api/client';

describe('Pilot Chunk 1 UI fixes', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });
  afterEach(() => {
    cleanup();
  });

  it('formats duration in seconds, minutes+seconds, and hours+minutes', () => {
    expect(formatDurationCompact(null)).toBe('—');
    expect(formatDurationCompact(45 / 3600)).toBe('45s');
    expect(formatDurationCompact(750 / 3600)).toBe('12m 30s');
    expect(formatDurationCompact(1.25)).toBe('1h 15m');
  });

  it('renders employee search input in VerifiedEmployeeTable', () => {
    const onSearch = vi.fn();
    render(
      <VerifiedEmployeeTable
        employees={[]}
        onOpenAddModal={vi.fn()}
        onEditEmployee={vi.fn()}
        onDeleteEmployee={vi.fn()}
        employeeSearch="1042"
        onSearchChange={onSearch}
      />
    );
    const input = screen.getByLabelText('Search employees by name or ID') as HTMLInputElement;
    expect(input.value).toBe('1042');
    fireEvent.change(input, { target: { value: 'Maria' } });
    expect(onSearch).toHaveBeenCalledWith('Maria');
  });

  it('submits EditEmployeeModal without extra *_name fields', async () => {
    useAppStore.setState({
      serverDictionaries: {
        companies: [{ id: 'c1', code: 'FS', name: 'Five Star', is_active: true }],
        locations: [{ id: 'l1', code: 'PSY', name: 'Pasay', is_active: true }],
        departments: [{ id: 'd1', code: 'OPS', name: 'Operation', is_active: true }],
        location_departments: [{ location_id: 'l1', department_id: 'd1', is_active: true }],
        tasks: [],
      } as any,
    });
    const onSubmit = vi.fn().mockResolvedValue(true);
    render(
      <EditEmployeeModal
        isOpen
        onClose={vi.fn()}
        onSubmit={onSubmit}
        employee={{
          id: 'e1',
          employee_id: '1088',
          full_name: 'Juan Dela Cruz',
          email: 'juan@fivestarbus.com',
          company_id: 'c1',
          company_name: 'Five Star',
          location_id: 'l1',
          location_name: 'Pasay',
          department_id: 'd1',
          department_name: 'Operation',
          is_active: true,
        } as any}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Save Changes/i }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    const payload = onSubmit.mock.calls[0][1];
    expect(payload).not.toHaveProperty('company_name');
    expect(payload).not.toHaveProperty('location_name');
    expect(payload).not.toHaveProperty('department_name');
  });

  it('shows delegate owner name preview before adding in TicketDelegationsPanel', async () => {
    useAppStore.setState({
      currentUser: { id: 'u1', role: 'it', name: 'Tech' } as any,
      ticketDelegations: { t1: [] },
      fetchTicketDelegations: vi.fn().mockResolvedValue([]),
      grantTicketDelegation: vi.fn().mockResolvedValue(true),
    });
    vi.spyOn(directoryApi, 'lookupEmployee').mockResolvedValue({
      id: 'e1',
      employee_id: '1042',
      full_name: 'Maria Santos',
      email: 'maria@fivestarbus.com',
      company_id: 'c1',
      company_name: 'Five Star',
      location_id: 'l1',
      location_name: 'Pasay',
      department_id: 'd1',
      department_name: 'Cash Management',
      is_active: true,
    });

    render(<TicketDelegationsPanel ticketId="t1" canManage />);
    fireEvent.click(screen.getByRole('button', { name: /Add Delegate/i }));
    fireEvent.change(screen.getByPlaceholderText('e.g. FS-1042'), {
      target: { value: '1042' },
    });

    await waitFor(() => {
      expect(screen.getByTestId('delegate-owner-preview').textContent).toContain('Maria Santos');
    });
  });
});
