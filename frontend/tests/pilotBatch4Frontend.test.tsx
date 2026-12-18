// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { formatPersonNameLastFirst } from '../src/utils/nameFormat';
import { AddEmployeeModal } from '../src/features/team/components/AddEmployeeModal';
import { EditEmployeeModal } from '../src/features/team/components/EditEmployeeModal';
import { PastJobLogModal } from '../src/components/tickets/PastJobLogModal';
import { useAppStore } from '../src/store/useAppStore';
import { directoryApi, ticketsApi } from '../src/api/client';

const dicts = {
  companies: [{ id: 'comp-1', code: 'FS', name: 'Five Star Bus' }],
  locations: [{ id: 'loc-1', code: 'PSY', name: 'Pasay Terminal' }],
  departments: [{ id: 'dept-1', code: 'OPS', name: 'Operations' }],
  location_departments: [{ location_id: 'loc-1', department_id: 'dept-1' }],
  tasks: [{ id: 't-1', code: 'PRN-TS', name: 'Printer Troubleshoot' }],
};

describe('Pilot Batch 4 Frontend (Last, First Name Formatting)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useAppStore.setState({
      currentUser: {
        id: 'admin-1',
        name: 'IT Administrator',
        email: 'admin@fivestar.com',
        role: 'admin',
        title: 'IT Administrator',
        avatar: 'IT',
      },
      serverDictionaries: dicts,
      toasts: [],
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('formats standard, middle-initial, suffix, and compound surnames cleanly', () => {
    expect(formatPersonNameLastFirst('Maria Santos')).toBe('Santos, Maria');
    expect(formatPersonNameLastFirst('Elena R. Bautista')).toBe('Bautista, Elena R.');
    expect(formatPersonNameLastFirst('Juan Dela Cruz Jr.')).toBe('Dela Cruz, Juan Jr.');
    expect(formatPersonNameLastFirst('Maria R. De Los Santos')).toBe('De Los Santos, Maria R.');
    expect(formatPersonNameLastFirst('Santos,  Maria')).toBe('Santos, Maria');
    expect(formatPersonNameLastFirst('Unspecified')).toBe('Unspecified');
    expect(formatPersonNameLastFirst('Employee #1042')).toBe('Employee #1042');
    expect(formatPersonNameLastFirst('Reynaldo')).toBe('Reynaldo');
  });

  it('AddEmployeeModal formats Full Name on blur and submits standardized Last, First', async () => {
    const onSubmit = vi.fn().mockResolvedValue(true);
    render(<AddEmployeeModal isOpen={true} onClose={vi.fn()} onSubmit={onSubmit} />);

    fireEvent.change(screen.getByPlaceholderText('e.g. 1042'), {
      target: { value: '8881' },
    });
    const nameInput = screen.getByPlaceholderText('e.g. Bautista, Elena R.') as HTMLInputElement;
    fireEvent.change(nameInput, { target: { value: 'Juan Dela Cruz Jr.' } });
    fireEvent.blur(nameInput);
    expect(nameInput.value).toBe('Dela Cruz, Juan Jr.');

    fireEvent.click(screen.getByRole('button', { name: /Save Profile/i }));
    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({
          employee_id: '8881',
          full_name: 'Dela Cruz, Juan Jr.',
        })
      );
    });
  });

  it('EditEmployeeModal formats Full Name on blur and submits standardized Last, First', async () => {
    const onSubmit = vi.fn().mockResolvedValue(true);
    render(
      <EditEmployeeModal
        isOpen={true}
        onClose={vi.fn()}
        onSubmit={onSubmit}
        employee={{
          id: 'emp-1',
          employee_id: '1088',
          full_name: 'Juan Dela Cruz Jr.',
          email: 'juan@fivestarbus.com',
          company_id: 'comp-1',
          company_name: 'Five Star Bus',
          location_id: 'loc-1',
          location_name: 'Pasay Terminal',
          department_id: 'dept-1',
          department_name: 'Operations',
          is_active: true,
        }}
      />
    );

    const nameInput = screen.getByPlaceholderText('e.g. Bautista, Elena R.') as HTMLInputElement;
    fireEvent.blur(nameInput);
    expect(nameInput.value).toBe('Dela Cruz, Juan Jr.');

    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(
        'emp-1',
        expect.objectContaining({
          full_name: 'Dela Cruz, Juan Jr.',
        })
      );
    });
  });

  it('PastJobLogModal formats custom Requester Name on blur before creating past job', async () => {
    vi.spyOn(directoryApi, 'lookupEmployee').mockRejectedValue(new Error('404'));
    const createSpy = vi.spyOn(ticketsApi, 'createPastJobLog').mockResolvedValue({
      id: 't-p4',
      ticket_code: 'T-2612-0901',
      status: 'CLSD',
      requester_name: 'Reyes, Danilo II',
    } as any);

    render(<PastJobLogModal isOpen={true} onClose={vi.fn()} onCreated={vi.fn()} />);

    const nameInput = screen.getByLabelText('Past Job Requester Name') as HTMLInputElement;
    fireEvent.change(nameInput, { target: { value: 'Danilo Reyes II' } });
    fireEvent.blur(nameInput);
    expect(nameInput.value).toBe('Reyes, Danilo II');

    fireEvent.click(screen.getByRole('button', { name: 'Save Past Job Log' }));
    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          requester_name: 'Reyes, Danilo II',
        })
      );
    });
  });
});
