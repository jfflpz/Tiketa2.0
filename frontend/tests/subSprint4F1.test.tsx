// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { AssetRegistryView } from '../src/features/assets/AssetRegistryView';
import { mapStaffTicket } from '../src/utils/mapStaffTicket';
import { ROLE_ALLOWED_VIEWS } from '../src/utils/permissions';
import { useAppStore } from '../src/store/useAppStore';
import { assetsApi, type AssetOut, type AssetServiceHistoryOut, type StaffTicketResponse } from '../src/api/client';

vi.mock('../src/api/client', async () => {
  const actual = await vi.importActual<typeof import('../src/api/client')>('../src/api/client');
  return {
    ...actual,
    assetsApi: {
      ...actual.assetsApi,
      list: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      getHistory: vi.fn(),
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

const sampleAsset: AssetOut = {
  id: 'asset-1',
  asset_tag: 'FS-PC-001',
  serial_number: 'SN-9901',
  name: 'Pasay Counter 1 PC',
  asset_type: 'desktop',
  manufacturer: 'Dell',
  model: 'OptiPlex 7010',
  company_id: 'comp-1',
  company_name: 'Five Star Bus',
  location_id: 'loc-1',
  location_name: 'Pasay Terminal',
  department_id: 'dept-1',
  department_name: 'Operations',
  acquired_at: '2025-01-15',
  acquisition_cost: 35000,
  status: 'active',
  is_active: true,
  created_at: '2025-01-15T00:00:00Z',
  updated_at: '2025-01-15T00:00:00Z',
};

const sampleHistory: AssetServiceHistoryOut = {
  asset: sampleAsset,
  total_tickets: 1,
  completed_tickets: 1,
  known_cost_ticket_count: 1,
  total_known_service_cost: 1250,
  total_labor_hours: 1.5,
  offset: 0,
  limit: 10,
  items: [
    {
      ticket_id: 't-1',
      ticket_code: 'T-2612-4001',
      task_code: 'PRN-TS',
      status: 'CLSD',
      mode: 'SITE',
      date_started: '2026-12-01',
      duration: 1.5,
      service_cost: 1250,
      requester_name: 'Maria Santos',
      technician_name: 'Tech Alex',
      created_at: '2026-12-01T08:00:00Z',
    },
  ],
};

describe('Sub-sprint 4 F-F1: Individual Asset Registry & Ticket Service History UI', () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({
      currentUser: {
        id: 'u-1',
        name: 'IT Tech',
        email: 'it@example.com',
        role: 'it',
        title: 'IT Specialist',
        avatar: 'IT',
      },
      serverDictionaries: dictionaries,
      toasts: [],
      fetchDictionaries: vi.fn().mockResolvedValue(undefined),
    });
  });

  it('1. lists assets, registers a new asset, and loads service history for IT/Admin', async () => {
    vi.mocked(assetsApi.list).mockResolvedValue([sampleAsset]);
    vi.mocked(assetsApi.create).mockResolvedValueOnce({
      ...sampleAsset,
      id: 'asset-2',
      asset_tag: 'FS-PRN-002',
      name: 'Bay 2 Printer',
    });
    vi.mocked(assetsApi.getHistory).mockResolvedValueOnce(sampleHistory);

    render(<AssetRegistryView />);

    await waitFor(() => {
      expect(screen.getByText('FS-PC-001')).toBeTruthy();
      expect(screen.getByText('Pasay Counter 1 PC')).toBeTruthy();
    });

    // Open service history
    fireEvent.click(screen.getByRole('button', { name: /History/i }));
    await waitFor(() => {
      expect(assetsApi.getHistory).toHaveBeenCalledWith(
        'asset-1',
        { offset: 0, limit: 10 },
        expect.any(AbortSignal)
      );
      expect(screen.getByText('T-2612-4001')).toBeTruthy();
      expect(screen.getByText('PHP 1250')).toBeTruthy();
    });

    // Register new asset
    fireEvent.click(screen.getByRole('button', { name: /Register Asset/i }));
    fireEvent.change(screen.getByPlaceholderText('FS-PC-001'), {
      target: { value: 'FS-PRN-002' },
    });
    fireEvent.change(screen.getByPlaceholderText('Pasay Counter 1 PC'), {
      target: { value: 'Bay 2 Printer' },
    });
    const submitButtons = screen.getAllByRole('button', { name: /Register Asset/i });
    fireEvent.click(submitButtons[submitButtons.length - 1]);

    await waitFor(() => {
      expect(assetsApi.create).toHaveBeenCalledWith(
        expect.objectContaining({
          asset_tag: 'FS-PRN-002',
          name: 'Bay 2 Printer',
          company_id: 'comp-1',
          location_id: 'loc-1',
          department_id: 'dept-1',
        })
      );
    });
  });

  it('2. allows Register/Edit controls for supervisor role with admin parity', async () => {
    vi.mocked(assetsApi.list).mockResolvedValueOnce([sampleAsset]);
    useAppStore.setState({
      currentUser: {
        id: 'u-2',
        name: 'Supervisor',
        email: 'sup@example.com',
        role: 'supervisor',
        title: 'IT Supervisor',
        avatar: 'SV',
      },
    });

    render(<AssetRegistryView />);
    await waitFor(() => {
      expect(screen.getByText('FS-PC-001')).toBeTruthy();
    });

    expect(screen.getByRole('button', { name: /Register Asset/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Edit FS-PC-001/i })).toBeTruthy();
  });

  it('3. maps asset_id and service_cost in mapStaffTicket and grants assets view to all staff roles', () => {
    const raw: StaffTicketResponse = {
      id: 't-99',
      ticket_code: 'T-2612-4099',
      company_id: 'comp-1',
      location_id: 'loc-1',
      department_id: 'dept-1',
      requester_name: 'Maria Santos',
      task_code: 'PRN-TS',
      description: 'Printer jam',
      mode: 'SITE',
      month: 'December 2026',
      date_started: '2026-12-09',
      date_finished: null,
      time_started: '08:00:00',
      time_finished: null,
      duration: null,
      status: 'PROG',
      assigned_tech_id: 'u-1',
      user_confirmed_at: null,
      asset_id: 'asset-1',
      service_cost: '750.50',
      created_at: '2026-12-09T08:00:00Z',
    };

    const mapped = mapStaffTicket(raw, dictionaries);
    expect(mapped.assetId).toBe('asset-1');
    expect(mapped.serviceCost).toBe(750.5);

    expect(ROLE_ALLOWED_VIEWS.intern).toContain('assets');
    expect(ROLE_ALLOWED_VIEWS.it).toContain('assets');
    expect(ROLE_ALLOWED_VIEWS.supervisor).toContain('assets');
    expect(ROLE_ALLOWED_VIEWS.admin).toContain('assets');
  });
});
