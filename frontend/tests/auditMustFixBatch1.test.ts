// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getAllowedViewsForUser, hasPermission } from '../src/utils/permissions';
import { persistMatchToken, getPersistedMatchToken, persistEmployeeProfile, getPersistedEmployeeProfile } from '../src/utils/session';
import { useAppStore } from '../src/store/useAppStore';
import { adminApi, ticketsApi, accountRequestsApi } from '../src/api/client';

describe('Audit Must-Fix Batch 1: Auth, Permissions & API Contracts', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('1. getAllowedViewsForUser includes assets for all roles and categories for admin when effectivePermissions is set', () => {
    const itViews = getAllowedViewsForUser({
      role: 'it',
      effectivePermissions: ['workbench:access', 'tickets:view'],
    });
    expect(itViews).toContain('assets');
    expect(itViews).toContain('calendar');
    expect(itViews).not.toContain('categories');

    const adminViews = getAllowedViewsForUser({
      role: 'admin',
      effectivePermissions: ['tickets:view', 'team:manage'],
    });
    expect(adminViews).toContain('assets');
    expect(adminViews).toContain('categories');

    expect(hasPermission({ role: 'it' }, 'notes:edit')).toBe(true);
  });

  it('2. updateITMemberApi persists profile fields via adminApi.updateUser without spurious role_change when role is unchanged', async () => {
    const updateUserSpy = vi.spyOn(adminApi, 'updateUser').mockResolvedValue({
      id: 'u-1',
      username: 'tech1',
      email: 'new@example.com',
      full_name: 'New Name',
      role: 'it',
      is_active: true,
    });
    const acctSpy = vi.spyOn(accountRequestsApi, 'create').mockResolvedValue({} as any);
    vi.spyOn(useAppStore.getState(), 'fetchITMembers').mockResolvedValue(undefined);

    useAppStore.setState({
      itTeamMembers: [
        {
          id: 'u-1',
          name: 'Old Name',
          email: 'old@example.com',
          username: 'tech1',
          role: 'IT Specialist',
          systemRole: 'it',
          is_active: true,
          avatar: 'ON',
          status: 'active',
          department: 'IT',
          activeTickets: 0,
          ticketsClosed: 0,
          flameScore: 0,
          primaryLocation: 'Pasay',
        },
      ],
    });

    const ok = await useAppStore.getState().updateITMemberApi('u-1', {
      name: 'New Name',
      email: 'new@example.com',
      systemRole: 'it',
      department: 'IT',
      primaryLocation: 'Pasay',
      is_active: true,
      custom_permissions: ['tickets:view'],
    });

    expect(ok).toBe(true);
    expect(acctSpy).not.toHaveBeenCalled();
    expect(updateUserSpy).toHaveBeenCalledWith('u-1', {
      full_name: 'New Name',
      email: 'new@example.com',
      custom_permissions: ['tickets:view'],
    });
  });

  it('3. confirmClosure routes staff override through updateTicketStatusApi instead of employee confirm-closure', async () => {
    const empConfirmSpy = vi.spyOn(ticketsApi, 'confirmClosure').mockResolvedValue({} as any);
    const updateStatusSpy = vi.spyOn(useAppStore.getState(), 'updateTicketStatusApi').mockResolvedValue(true);

    useAppStore.setState({
      tickets: [
        {
          id: 'ticket-1',
          ticketCode: 'T-2612-0001',
          company: 'FSB',
          companyCode: 'FSB',
          mode: 'SITE',
          department: 'OPS',
          departmentCode: 'OPS',
          requestor: 'Maria',
          task: 'Printer',
          taskCode: 'PRN-TS',
          description: 'Issue',
          month: 'December 2026',
          dateStarted: '2026-12-09',
          timeStarted: '08:00:00',
          status: 'RESL',
          location: 'Pasay',
          locationCode: 'PSY',
          priority: 'Medium',
          createdAt: '2026-12-09T08:00:00Z',
        },
      ],
    });

    await useAppStore.getState().confirmClosure('ticket-1');
    expect(empConfirmSpy).not.toHaveBeenCalled();
    expect(updateStatusSpy).toHaveBeenCalledWith('ticket-1', 'CLSD');
  });

  it('4. session helpers store match token and profile in sessionStorage, not localStorage', () => {
    persistMatchToken('match-secret');
    persistEmployeeProfile({ fullName: 'Maria', company: 'FSB', location: 'Pasay', department: 'OPS' });

    expect(window.localStorage.getItem('tiketa_employee_match_token')).toBeNull();
    expect(window.localStorage.getItem('tiketa_employee_profile')).toBeNull();
    expect(getPersistedMatchToken()).toBe('match-secret');
    expect(getPersistedEmployeeProfile()?.fullName).toBe('Maria');
  });
});
