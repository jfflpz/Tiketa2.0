// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { CategoryCatalogView } from '../src/features/categories/CategoryCatalogView';
import { useAppStore } from '../src/store/useAppStore';
import { categoriesApi, type CategoryEventOut, type CategoryTreeNodeOut } from '../src/api/client';

vi.mock('../src/api/client', async () => {
  const actual = await vi.importActual<typeof import('../src/api/client')>('../src/api/client');
  return {
    ...actual,
    categoriesApi: {
      ...actual.categoriesApi,
      getTree: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      getAudit: vi.fn(),
    },
  };
});

const sampleTree: CategoryTreeNodeOut[] = [
  {
    code: 'PRN-TS',
    name: 'Printer Troubleshooting',
    parent_code: null,
    default_risk: 'Medium',
    effective_risk: 'Medium',
    risk_source: 'explicit',
    is_active: true,
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    children: [
      {
        code: 'PRN-THERMAL',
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

const sampleAudit: CategoryEventOut[] = [
  {
    id: 'ev-1',
    category_code: 'PRN-TS',
    actor_name: 'Admin User',
    actor_role: 'admin',
    event_type: 'created',
    changes: { name: 'Printer Troubleshooting', default_risk: 'Medium' },
    created_at: '2026-12-01T08:00:00Z',
  },
];

describe('Sub-sprint 4 F-G1: Hierarchical Category Catalog, Default Risks & Audit Trail Admin UI', () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({
      currentUser: {
        id: 'u-admin',
        name: 'Admin User',
        email: 'admin@example.com',
        role: 'admin',
        title: 'System Administrator',
        avatar: 'AD',
      },
      toasts: [],
    });
  });

  it('1. renders category tree with explicit/inherited risks and loads audit trail', async () => {
    vi.mocked(categoriesApi.getTree).mockResolvedValue(sampleTree);
    vi.mocked(categoriesApi.getAudit).mockResolvedValueOnce(sampleAudit);

    render(<CategoryCatalogView />);

    await waitFor(() => {
      expect(screen.getByText('PRN-TS')).toBeTruthy();
      expect(screen.getByText('PRN-THERMAL')).toBeTruthy();
    });

    expect(screen.getByText('(explicit)')).toBeTruthy();
    expect(screen.getByText('(inherited)')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Audit PRN-TS/i }));
    await waitFor(() => {
      expect(categoriesApi.getAudit).toHaveBeenCalledWith('PRN-TS', { offset: 0, limit: 50 });
      expect(screen.getByTestId('category-audit-panel')).toBeTruthy();
      expect(screen.getByText(/created/i)).toBeTruthy();
    });
  });

  it('2. creates a subcategory under a parent and toggles include_inactive', async () => {
    vi.mocked(categoriesApi.getTree).mockResolvedValue(sampleTree);
    vi.mocked(categoriesApi.create).mockResolvedValueOnce({
      code: 'PRN-LASER',
      name: 'Laser Printer',
      parent_code: 'PRN-TS',
      default_risk: 'High',
      effective_risk: 'High',
      risk_source: 'explicit',
      is_active: true,
      created_at: '2026-12-09T00:00:00Z',
      updated_at: '2026-12-09T00:00:00Z',
    });

    render(<CategoryCatalogView />);

    await waitFor(() => {
      expect(screen.getByText('PRN-TS')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /\+ Subcategory/i }));
    fireEvent.change(screen.getByPlaceholderText('PRN-THERMAL'), {
      target: { value: 'PRN-LASER' },
    });
    fireEvent.change(screen.getByPlaceholderText('Thermal Receipt Printer'), {
      target: { value: 'Laser Printer' },
    });
    const severitySelect = screen.getByLabelText(/Severity Level/i) as HTMLSelectElement;
    expect(Array.from(severitySelect.options).map((o) => o.value)).not.toContain('Critical');
    fireEvent.change(severitySelect, {
      target: { value: 'High' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Create Category/i }));

    await waitFor(() => {
      expect(categoriesApi.create).toHaveBeenCalledWith({
        code: 'PRN-LASER',
        name: 'Laser Printer',
        parent_code: 'PRN-TS',
        default_risk: 'High',
      });
    });

    fireEvent.click(screen.getByLabelText(/Include Inactive/i));
    await waitFor(() => {
      expect(categoriesApi.getTree).toHaveBeenLastCalledWith(true);
    });
  });
});
