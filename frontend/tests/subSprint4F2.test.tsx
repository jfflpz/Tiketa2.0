// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { AssetServiceAgeReportSection } from '../src/features/reports/components/tables/AssetServiceAgeReportSection';
import { reportsApi, type AssetServiceAgeReportResponse } from '../src/api/client';

vi.mock('../src/api/client', async () => {
  const actual = await vi.importActual<typeof import('../src/api/client')>('../src/api/client');
  return {
    ...actual,
    reportsApi: {
      ...actual.reportsApi,
      getAssetServiceAgeReport: vi.fn(),
    },
  };
});

const sampleReport: AssetServiceAgeReportResponse = {
  date_from: '2026-12-01',
  date_to: '2026-12-31',
  all_time: false,
  as_of: '2026-12-09',
  units: {
    age: 'months',
    age_days: 'days',
    service_count: 'tickets',
    labor: 'hours',
    service_cost: 'currency',
    acquisition_cost: 'currency',
  },
  total: 30,
  offset: 0,
  limit: 25,
  summary: {
    total_assets: 30,
    assets_with_known_age: 24,
    assets_with_unknown_age: 6,
    assets_with_tickets: 12,
    assets_without_tickets: 18,
    assets_with_known_acquisition_cost: 20,
    assets_with_unknown_acquisition_cost: 10,
    total_tickets: 18,
    total_completed_tickets: 15,
    unlinked_tickets_in_window: 4,
    total_known_labor_hours: 22.5,
    total_known_service_cost: 4500,
    known_service_cost_tickets: 14,
    missing_service_cost_tickets: 4,
  },
  items: [
    {
      asset_id: 'asset-1',
      asset_tag: 'FS-PC-001',
      name: 'Pasay Counter 1 PC',
      asset_type: 'desktop',
      status: 'active',
      company_id: 'comp-1',
      company_name: 'Five Star Bus',
      location_id: 'loc-1',
      location_name: 'Pasay Terminal',
      department_id: 'dept-1',
      department_name: 'Operations',
      acquired_at: '2025-01-15',
      age_known: true,
      age_days: 693,
      age_months: 22.8,
      acquisition_cost: 35000,
      ticket_count: 3,
      completed_ticket_count: 3,
      known_labor_hours: 4.5,
      known_service_cost: 1500,
      known_cost_ticket_count: 2,
      missing_cost_ticket_count: 1,
      data_gaps: ['missing_service_cost'],
    },
  ],
};

describe('Sub-sprint 4 F-F2: Asset Service-Age & Cost Aggregation Report UI', () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('1. renders summary metrics, asset rows, data gaps, and paginates', async () => {
    vi.mocked(reportsApi.getAssetServiceAgeReport).mockResolvedValue(sampleReport);

    render(
      <AssetServiceAgeReportSection
        filters={{ date_from: '2026-12-01', date_to: '2026-12-31' }}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('FS-PC-001')).toBeTruthy();
    });

    expect(screen.getByText('PHP 4500')).toBeTruthy();
    expect(screen.getByText('4 unlinked in window')).toBeTruthy();
    expect(screen.getByText('22.8 mo')).toBeTruthy();
    expect(screen.getByText('missing_service_cost')).toBeTruthy();
    expect(screen.getByText(/Page 1 of 2/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Next/i }));
    await waitFor(() => {
      expect(reportsApi.getAssetServiceAgeReport).toHaveBeenLastCalledWith(
        expect.objectContaining({ offset: 25, limit: 25 }),
        expect.any(AbortSignal)
      );
    });
  });

  it('2. updates query filters for status, include_unserviced, include_inactive, and all_time', async () => {
    vi.mocked(reportsApi.getAssetServiceAgeReport).mockResolvedValue(sampleReport);

    render(
      <AssetServiceAgeReportSection
        filters={{ date_from: '2026-12-01', date_to: '2026-12-31' }}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('FS-PC-001')).toBeTruthy();
    });

    fireEvent.change(screen.getByLabelText(/Filter asset status/i), {
      target: { value: 'maintenance' },
    });
    fireEvent.click(screen.getByLabelText(/Include Unserviced/i));
    fireEvent.click(screen.getByLabelText(/Include Inactive/i));
    fireEvent.click(screen.getByLabelText(/All Time/i));

    await waitFor(() => {
      expect(reportsApi.getAssetServiceAgeReport).toHaveBeenLastCalledWith(
        expect.objectContaining({
          status: 'maintenance',
          include_unserviced: false,
          include_inactive: true,
          all_time: true,
          date_from: undefined,
          date_to: undefined,
        }),
        expect.any(AbortSignal)
      );
    });
  });
});
