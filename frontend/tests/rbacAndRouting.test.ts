import { describe, it, expect } from 'vitest';
import { resolvePathToView, viewToCanonicalPath } from '../src/utils/routeUtils';
import { ROLE_ALLOWED_VIEWS } from '../src/App';
import { getAllowedViewsForUser, getEffectivePermissions, hasPermission } from '../src/utils/permissions';
import type { ActiveView } from '../src/store/slices/uiSlice';

describe('Route Utils & Canonical Paths', () => {
  it('resolves public root and kiosk paths to public route', () => {
    expect(resolvePathToView('/')).toBe('public');
    expect(resolvePathToView('')).toBe('public');
    expect(resolvePathToView('/report')).toBe('public');
    expect(resolvePathToView('/kiosk')).toBe('public');
  });

  it('resolves dashboard and overview paths to overview view', () => {
    expect(resolvePathToView('/dashboard')).toBe('overview');
    expect(resolvePathToView('/overview')).toBe('overview');
  });

  it('resolves deep link staff routes correctly', () => {
    const validStaffViews: ActiveView[] = [
      'overview',
      'tickets',
      'workbench',
      'calendar',
      'notes',
      'joblogs',
      'terminals',
      'analytics',
      'reports',
      'team',
    ];

    for (const view of validStaffViews) {
      expect(resolvePathToView(`/${view}`)).toBe(view);
    }
  });

  it('maps active views to canonical paths', () => {
    expect(viewToCanonicalPath('overview')).toBe('/dashboard');
    expect(viewToCanonicalPath('tickets')).toBe('/tickets');
    expect(viewToCanonicalPath('analytics')).toBe('/analytics');
    expect(viewToCanonicalPath('reports')).toBe('/reports');
    expect(viewToCanonicalPath('workbench')).toBe('/workbench');
  });
});

describe('Role-Based Access Control (RBAC) Matrix', () => {
  it('intern has access ONLY to overview, workbench, calendar, assets, notes, joblogs, directory', () => {
    const allowed = ROLE_ALLOWED_VIEWS.intern;
    expect(allowed).toEqual(['overview', 'workbench', 'calendar', 'assets', 'notes', 'joblogs', 'directory']);
    expect(allowed).not.toContain('tickets');
    expect(allowed).not.toContain('terminals');
    expect(allowed).not.toContain('analytics');
    expect(allowed).not.toContain('reports');
    expect(allowed).not.toContain('team');
  });

  it('it role has access to operational fleet views plus directory', () => {
    const allowed = ROLE_ALLOWED_VIEWS.it;
    expect(allowed).toEqual(['overview', 'tickets', 'workbench', 'calendar', 'assets', 'notes', 'joblogs', 'terminals', 'directory']);
    expect(allowed).toContain('tickets');
    expect(allowed).toContain('terminals');
    expect(allowed).toContain('directory');
    expect(allowed).not.toContain('analytics');
    expect(allowed).not.toContain('reports');
    expect(allowed).not.toContain('team');
  });

  it('supervisor role has full admin parity across all 13 views', () => {
    const allowed = ROLE_ALLOWED_VIEWS.supervisor;
    expect(allowed).toHaveLength(13);
    expect(allowed).toEqual([
      'overview',
      'tickets',
      'workbench',
      'calendar',
      'assets',
      'notes',
      'joblogs',
      'terminals',
      'companies',
      'analytics',
      'reports',
      'team',
      'categories',
    ]);
  });

  it('admin role has full access to all 13 views without omission', () => {
    const allowed = ROLE_ALLOWED_VIEWS.admin;
    expect(allowed).toHaveLength(13);
    expect(allowed).toEqual([
      'overview',
      'tickets',
      'workbench',
      'calendar',
      'assets',
      'notes',
      'joblogs',
      'terminals',
      'companies',
      'analytics',
      'reports',
      'team',
      'categories',
    ]);
  });

  it('derives views and actions from effectivePermissions independently of staff title (F-B1)', () => {
    const partTimer = {
      role: 'it' as const,
      title: 'IT Part-Timer',
      effectivePermissions: ['workbench:access', 'notes:view'],
    };
    expect(getEffectivePermissions(partTimer)).toEqual(['workbench:access', 'notes:view']);
    expect(hasPermission(partTimer, 'tickets:claim')).toBe(false);
    expect(getAllowedViewsForUser(partTimer)).toEqual(['calendar', 'assets', 'overview', 'workbench', 'joblogs', 'directory', 'notes']);

    const promotedIntern = {
      role: 'intern' as const,
      title: 'Senior IT Analyst',
      effectivePermissions: ['workbench:access', 'notes:view', 'tickets:view', 'tickets:claim'],
    };
    expect(hasPermission(promotedIntern, 'tickets:claim')).toBe(true);
    expect(getAllowedViewsForUser(promotedIntern)).toContain('tickets');
  });

  it('unlocks analytics/reports views for IT users granted custom_permissions', () => {
    const itWithAnalytics = {
      role: 'it' as const,
      effectivePermissions: ['workbench:access', 'tickets:view', 'analytics:view'],
      custom_permissions: ['analytics:view'],
    };
    expect(getAllowedViewsForUser(itWithAnalytics)).toContain('analytics');
    expect(getAllowedViewsForUser(itWithAnalytics)).toContain('reports');
  });
});
