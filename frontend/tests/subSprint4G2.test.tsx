// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { KioskIntakeForm } from '../src/features/kiosk/components/KioskIntakeForm';
import { ClassificationRiskReportSection } from '../src/features/reports/components/tables/ClassificationRiskReportSection';
import { mapStaffTicket } from '../src/utils/mapStaffTicket';
import {
  categoriesApi,
  reportsApi,
  type CategoryTreeNodeOut,
  type ClassificationRiskReportResponse,
  type StaffTicketResponse,
} from '../src/api/client';

vi.mock('../src/api/client', async () => {
  const actual = await vi.importActual<typeof import('../src/api/client')>('../src/api/client');
  return {
    ...actual,
    categoriesApi: {
      ...actual.categoriesApi,
      listPublic: vi.fn(),
    },
    reportsApi: {
      ...actual.reportsApi,
      getClassificationRiskReport: vi.fn(),
    },
  };
});

const publicTree: CategoryTreeNodeOut[] = [
  {
    code: 'PRN-TS',
    name: 'Printer / Scanner Issue',
    parent_code: null,
    default_risk: 'Medium',
    effective_risk: 'Medium',
    risk_source: 'explicit',
    is_active: true,
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    children: [
      {
        code: 'PRN-THERMAL' as any,
        name: 'Thermal Printer',
        parent_code: 'PRN-TS',
        default_risk: null,
        effective_risk: 'Medium',
        risk_source: 'inherited',
        is_active: true,
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-01T00:00:00Z',
      },
    ],
  },
];

const sampleRiskReport: ClassificationRiskReportResponse = {
  date_from: '2026-12-01',
  date_to: '2026-12-31',
  all_time: false,
  total_tickets: 10,
  overridden_tickets: 2,
  risk_totals: { Low: 2, Medium: 5, High: 3 },
  categories: [
    {
      code: 'PRN-TS',
      name: 'Printer Troubleshooting',
      total_tickets: 6,
      direct_parent_tickets: 2,
      subcategory_tickets: 4,
      risk_breakdown: { Medium: 4, High: 2 },
      subcategories: [
        {
          code: 'PRN-THERMAL',
          name: 'Thermal Printer',
          total_tickets: 4,
          risk_breakdown: { Medium: 3, High: 1 },
        },
      ],
    },
  ],
};

describe('Sub-sprint 4 F-G2: Subcategory Selection, Server-Resolved Risk & Reporting UI', () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('1. mapStaffTicket maps server-resolved risk, risk_source, and parent_category_code', () => {
    const raw: StaffTicketResponse = {
      id: 't-g2-1',
      ticket_code: 'T-2612-5001',
      company_id: 'comp-1',
      location_id: 'loc-1',
      department_id: 'dept-1',
      requester_name: 'Maria Santos',
      task_code: 'PRN-THERMAL',
      parent_category_code: 'PRN-TS',
      resolved_risk: 'Critical',
      risk_source: 'override',
      risk_overridden_by_id: 'u-1',
      risk_overridden_at: '2026-12-09T09:00:00Z',
      description: 'Thermal printer board failure',
      mode: 'SITE',
      month: 'December 2026',
      date_started: '2026-12-09',
      date_finished: null,
      time_started: '09:00:00',
      time_finished: null,
      duration: null,
      status: 'PROG',
      assigned_tech_id: 'u-1',
      user_confirmed_at: null,
      created_at: '2026-12-09T09:00:00Z',
    };

    const mapped = mapStaffTicket(raw, null);
    expect(mapped.priority).toBe('Critical');
    expect(mapped.resolvedRisk).toBe('Critical');
    expect(mapped.riskSource).toBe('override');
    expect(mapped.parentCategoryCode).toBe('PRN-TS');
  });

  it('2. KioskIntakeForm renders subcategories from /categories/public and selects subcategory code', async () => {
    vi.mocked(categoriesApi.listPublic).mockResolvedValueOnce(publicTree);
    const onSelectTask = vi.fn();

    render(
      <KioskIntakeForm
        employeeId="FS-1001"
        onEmployeeIdChange={vi.fn()}
        registeredEmail="maria@example.com"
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
        onSelectTask={onSelectTask}
        description=""
        onDescriptionChange={vi.fn()}
        isSubmitting={false}
        onSubmit={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getAllByText('Thermal Printer').length).toBeGreaterThan(0);
    });

    fireEvent.click(screen.getAllByRole('button', { name: 'Thermal Printer' })[0]);
    expect(onSelectTask).toHaveBeenCalledWith('PRN-THERMAL');
  });

  it('3. ClassificationRiskReportSection renders breakdown, expands subcategories, and updates filters', async () => {
    vi.mocked(reportsApi.getClassificationRiskReport).mockResolvedValue(sampleRiskReport);

    render(
      <ClassificationRiskReportSection
        filters={{ date_from: '2026-12-01', date_to: '2026-12-31' }}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('PRN-TS')).toBeTruthy();
    });

    expect(screen.getByText(/Overridden:\s*2/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Toggle subcategories for PRN-TS/i }));
    expect(screen.getByText('PRN-THERMAL')).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/Filter by risk level/i), {
      target: { value: 'High' },
    });
    fireEvent.click(screen.getByLabelText(/All Time/i));

    await waitFor(() => {
      expect(reportsApi.getClassificationRiskReport).toHaveBeenLastCalledWith(
        expect.objectContaining({
          risk: 'High',
          all_time: true,
          date_from: undefined,
          date_to: undefined,
        }),
        expect.any(AbortSignal)
      );
    });
  });
});
