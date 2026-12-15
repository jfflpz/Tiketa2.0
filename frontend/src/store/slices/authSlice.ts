// @spec BF-02: Staff Login, Public Navigation & Dashboard Landing
import axios from 'axios';
import type { AppSliceCreator } from '../types';
import type { AuthenticatedUser, StaffRole, ActiveView } from './uiSlice';
import { authApi, setAccessToken, setEmployeeToken, setMatchToken } from '../../api/client';
import { resolvePathToView, getDefaultHomeForRole, viewToCanonicalPath } from '../../utils/routeUtils';
import { getAllowedViewsForUser } from '../../utils/permissions';
import { normalizeApiError } from '../../utils/errorUtils';

const getStaffTitle = (role: StaffRole): string => {
  switch (role) {
    case 'admin':
      return 'IT Administrator';
    case 'supervisor':
      return 'IT Helpdesk Supervisor';
    case 'intern':
      return 'IT Intern';
    case 'it':
    default:
      return 'Senior IT Support Specialist';
  }
};

export interface AuthSlice {
  currentUser: AuthenticatedUser | null;
  authSessionId: number;
  loginModalRole: StaffRole | null;
  isAuthenticating: boolean;
  authError: string | null;
  isHydratingAuth: boolean;
  hydrateAuthApi: () => Promise<boolean>;
  loginWithApi: (credentials: { username: string; password: string }) => Promise<boolean>;
  isLogoutModalOpen: boolean;
  openLogoutModal: () => void;
  closeLogoutModal: () => void;
  openLoginModal: (role?: StaffRole) => void;
  closeLoginModal: () => void;
  setCurrentUser: (user: AuthenticatedUser | null) => void;
  logoutToKiosk: (options?: { rememberProfile?: boolean; retainSession?: boolean }) => Promise<void>;
}

let isHydratingInFlight: Promise<boolean> | null = null;

export const createAuthSlice: AppSliceCreator<AuthSlice> = (set, get) => ({
  currentUser: null,
  authSessionId: 1,
  setCurrentUser: (user) => set({ currentUser: user }),
  loginModalRole: null,
  isLogoutModalOpen: false,
  isAuthenticating: false,
  authError: null,
  isHydratingAuth: true,

  hydrateAuthApi: async () => {
    if (get().currentUser) return true;
    if (isHydratingInFlight) return isHydratingInFlight;

    isHydratingInFlight = (async () => {
      try {
        const data = await authApi.refresh();
        if (data?.access_token && data?.user) {
          setAccessToken(data.access_token);
          const userRole: StaffRole = (data.user.role as StaffRole) || 'it';

          // BF-02: Check URL path on session restoration
          const currentPath = typeof window !== 'undefined' ? window.location.pathname : '/';
          const requestedRoute = resolvePathToView(currentPath);

          const defaultHome = getDefaultHomeForRole(userRole);
          let targetView: ActiveView = defaultHome;
          if (requestedRoute !== 'public') {
            // Guard deep links by allowed views for this user (including custom_permissions)
            const allowed = getAllowedViewsForUser({
              role: userRole,
              effectivePermissions: (data.user as { effective_permissions?: string[] }).effective_permissions,
              custom_permissions: (data.user as { custom_permissions?: string[] }).custom_permissions,
            });
            if (allowed.includes(requestedRoute)) {
              targetView = requestedRoute;
            } else {
              targetView = defaultHome;
            }
          }

          set({
            currentUser: {
              id: data.user.id,
              name: data.user.full_name,
              email: data.user.email,
              username: data.user.username,
              role: userRole,
              title: (data.user as { title?: string; staff_title?: string }).title ||
                (data.user as { staff_title?: string }).staff_title ||
                getStaffTitle(userRole),
              effectivePermissions: (data.user as { effective_permissions?: string[] }).effective_permissions,
              custom_permissions: (data.user as { custom_permissions?: string[] }).custom_permissions,
              avatar: data.user.full_name
                .split(' ')
                .map((n: string) => n[0])
                .join('')
                .slice(0, 2)
                .toUpperCase(),
              avatarUrl: data.user.avatar_url || null,
              availabilityStatus: data.user.availability_status || 'available',
              availabilityNote: data.user.availability_note ?? null,
              availabilityUpdatedAt: data.user.availability_updated_at ?? null,
              availabilityUpdatedByName: data.user.availability_updated_by_name ?? null,
            },
            authSessionId: get().authSessionId + 1,
            loginModalRole: null,
            activeView: targetView,
            isHydratingAuth: false,
          });
          get().fetchQueueApi();
          get().fetchITMembers?.();
          get().fetchDictionaries?.();
          return true;
        } else {
          setAccessToken(null);
          set({ currentUser: null, isHydratingAuth: false });
          return false;
        }
      } catch {
        setAccessToken(null);
        set({ currentUser: null, isHydratingAuth: false });
      } finally {
        isHydratingInFlight = null;
      }
      return false;
    })();

    return isHydratingInFlight;
  },

  loginWithApi: async ({ username, password }) => {
    set({ isAuthenticating: true, authError: null });
    try {
      const data = await authApi.login({ username, password });
      setAccessToken(data.access_token);
      setEmployeeToken(null);
      setMatchToken(null);

      const userRole: StaffRole = (data.user.role as StaffRole) || 'it';

      // F-01: Explicit login lands on canonical home for role
      const targetView: ActiveView = getDefaultHomeForRole(userRole);
      const canonicalPath = viewToCanonicalPath(targetView);
      localStorage.setItem('tiketa_active_view', targetView);

      // Clear verification override without consuming an employee closure confirmation
      if (get().verifyTicketCode) {
        get().setVerifyTicketCode(null);
      }

      // Update URL to role-specific canonical home
      if (typeof window !== 'undefined') {
        window.history.pushState(null, '', canonicalPath);
        window.dispatchEvent(new Event('popstate'));
      }

      set({
        currentUser: {
          id: data.user.id,
          name: data.user.full_name,
          email: data.user.email,
          username: data.user.username,
          role: userRole,
          title: (data.user as { title?: string; staff_title?: string }).title ||
            (data.user as { staff_title?: string }).staff_title ||
            getStaffTitle(userRole),
          effectivePermissions: (data.user as { effective_permissions?: string[] }).effective_permissions,
          custom_permissions: (data.user as { custom_permissions?: string[] }).custom_permissions,
          avatar: data.user.full_name
            .split(' ')
            .map((n: string) => n[0])
            .join('')
            .slice(0, 2)
            .toUpperCase(),
          avatarUrl: data.user.avatar_url || null,
          availabilityStatus: data.user.availability_status || 'available',
          availabilityNote: data.user.availability_note ?? null,
          availabilityUpdatedAt: data.user.availability_updated_at ?? null,
          availabilityUpdatedByName: data.user.availability_updated_by_name ?? null,
        },
        authSessionId: get().authSessionId + 1,
        loginModalRole: null,
        activeView: targetView,
        isAuthenticating: false,
      });
      get().fetchQueueApi();
      get().fetchITMembers?.();
      get().fetchDictionaries?.();

      get().addToast(
        `Welcome, ${data.user.full_name}!`,
        'Signed into IT Operations Workspace',
        'success'
      );
      return true;
    } catch (err: unknown) {
      let msg = normalizeApiError(err, 'Invalid username or password');
      if (axios.isAxiosError(err) && err.response?.status === 429) {
        const retrySec = Number(err.response.headers?.['retry-after'] ?? 900);
        if (Number.isFinite(retrySec) && retrySec >= 60) {
          const mins = Math.ceil(retrySec / 60);
          msg = `Too many failed attempts. Please try again in ${mins} minute${mins === 1 ? '' : 's'}.`;
        } else if (Number.isFinite(retrySec) && retrySec > 0) {
          msg = `Too many failed attempts. Please try again in ${retrySec}s.`;
        }
      }
      set({ authError: msg, isAuthenticating: false });
      get().addToast('Authentication Failed', msg, 'warning');
      return false;
    }
  },

  openLogoutModal: () => set({ isLogoutModalOpen: true }),
  closeLogoutModal: () => set({ isLogoutModalOpen: false }),
  openLoginModal: (role = 'it') => set({ loginModalRole: role }),
  closeLoginModal: () => set({ loginModalRole: null, authError: null }),

  logoutToKiosk: async (options) => {
    const userToRemember = get().currentUser;
    const shouldRemember = options?.rememberProfile ?? false;

    // F-01: Both exit choices revoke the staff session, clear sensitive domain state, stop polling and return to /report
    setEmployeeToken(null);
    setMatchToken(null);
    localStorage.removeItem('tiketa_active_view');
    if (shouldRemember && userToRemember) {
      try {
        const consentedCard = {
          name: userToRemember.name,
          username: userToRemember.username || userToRemember.email.split('@')[0],
          role: userToRemember.role,
        };
        localStorage.setItem('tiketa_remembered_profile', JSON.stringify(consentedCard));
      } catch {
        // quota exceeded or private mode
      }
    } else {
      localStorage.removeItem('tiketa_remembered_profile');
    }

    let revokeSucceeded = true;
    try {
      await authApi.logout();
    } catch {
      revokeSucceeded = false;
    } finally {
      setAccessToken(null);
      if (typeof window !== 'undefined') {
        window.history.pushState(null, '', '/report');
        window.dispatchEvent(new Event('popstate'));
      }
      get().resetReportsState?.();
      get().resetNotesState?.();
      set({
        currentUser: null,
        authSessionId: get().authSessionId + 1,
        selectedTicketId: null,
        inspectedTicket: null,
        isInspectingTicket: false,
        inspectTicketError: null,
        activeWorkbenchTicketId: null,
        workbenchTicket: null,
        isWorkbenchLoading: false,
        workbenchError: null,
        isQuickIntakeOpen: false,
        tickets: [],
      });

      if (!revokeSucceeded) {
        get().addToast(
          'Sign-out completed with warning',
          'Local session cleared. Server revocation failed (network/unreachable).',
          'warning'
        );
      } else {
        get().addToast(
          'Returned to Employee Ticket Screen',
          shouldRemember
            ? 'Profile remembered on this device (password required to sign in)'
            : 'Staff session signed out cleanly',
          'info'
        );
      }
    }
  },
});
