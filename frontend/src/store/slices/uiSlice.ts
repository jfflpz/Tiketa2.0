// frontend/src/store/slices/uiSlice.ts
// @spec BF-01: Normalized toast payload to prevent unrenderable object crashes
// @spec BF-02: URL-Aware Active View Synchronization
import type { StateCreator } from 'zustand';
import type { AvailabilityStatus } from '../../types/team';

export type ActiveView =
  | 'overview' // IT Screen 1: Personal Technician KPI Overview
  | 'tickets' // Screen 2: Active Ticket Lists (Table View & 3-Col Kanban Board)
  | 'workbench' // IT Screen 3: My Active Workbench (Active Focus Repair & Live Chat)
  | 'calendar' // Screen: Shared Operational Calendar & Approved Rescheduling
  | 'assets' // Screen: Individual Asset Registry & Service History
  | 'notes' // Screen 4: Saved Repair Notes Library
  | 'joblogs' // Screen 5: 15-Column Master Job Log Spreadsheet & AI Importer
  | 'terminals' // Screen 6: 15 Bus Terminal Hubs Monitor
  | 'companies' // Admin Screen: Transit Entities & Companies Directory
  | 'directory' // Staff Screen: Verified Employee Directory & Profile Proposals
  | 'team' // Admin Screen: IT Team Roster & Governance
  | 'categories' // Admin Screen: Hierarchical Category Catalog & Default Risks
  | 'analytics' // Admin Screen: Executive Analytics Overview
  | 'reports'; // Admin Screen: Dedicated 8 Standardized Reports Suite

export type StaffRole = 'intern' | 'it' | 'supervisor' | 'admin';
export type QueueFilterTab = 'ALL' | 'OPEN' | 'MY_ACTIVE' | 'RESL' | 'CLSD';

export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string;
  role: StaffRole;
  title: string;
  avatar: string;
  avatarUrl?: string | null;
  username?: string;
  status?: string;
  custom_permissions?: string[];
  effectivePermissions?: string[];
  availabilityStatus?: AvailabilityStatus;
  availabilityNote?: string | null;
  availabilityUpdatedAt?: string | null;
  availabilityUpdatedByName?: string | null;
}

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  type: 'success' | 'info' | 'warning';
}

export interface UISlice {
  activeView: ActiveView;
  setActiveView: (view: ActiveView) => void;
  sidebarCollapsed: boolean;
  toggleSidebar: () => void;
  mobileSidebarOpen: boolean;
  setMobileSidebarOpen: (open: boolean) => void;
  toggleMobileSidebar: () => void;
  activeOfficeLocationCode: string;
  setActiveOfficeLocationCode: (code: string) => void;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  toasts: ToastItem[];
  addToast: (title: string, description?: any, type?: 'success' | 'info' | 'warning') => void;
  removeToast: (id: string) => void;
}

export const createUISlice: StateCreator<any, [], [], UISlice> = (set, get) => ({
  activeView:
    (typeof window !== 'undefined' &&
      (localStorage.getItem('tiketa_active_view') as ActiveView)) ||
    'overview',
  setActiveView: (view) => {
    localStorage.setItem('tiketa_active_view', view);
    if (typeof window !== 'undefined') {
      const canonical = view === 'overview' ? '/dashboard' : `/${view}`;
      const current = window.location.pathname;
      if (current !== canonical && !(canonical === '/dashboard' && current === '/overview')) {
        window.history.pushState(null, '', canonical);
      }
    }
    set({ activeView: view });
  },

  sidebarCollapsed: false,
  toggleSidebar: () => set((state: any) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
  mobileSidebarOpen: false,
  setMobileSidebarOpen: (open: boolean) => set({ mobileSidebarOpen: open }),
  toggleMobileSidebar: () => set((state: any) => ({ mobileSidebarOpen: !state.mobileSidebarOpen })),

  activeOfficeLocationCode: 'CMA',
  setActiveOfficeLocationCode: (code) => set({ activeOfficeLocationCode: code }),

  theme:
    typeof window !== 'undefined' && localStorage.getItem('tiketa_theme') === 'dark'
      ? 'dark'
      : 'light',
  toggleTheme: () =>
    set((state: any) => {
      const next = state.theme === 'dark' ? 'light' : 'dark';
      if (typeof window !== 'undefined') {
        localStorage.setItem('tiketa_theme', next);
        document.documentElement.classList.toggle('dark', next === 'dark');
      }
      return { theme: next };
    }),

  toasts: [],
  addToast: (title, description, type = 'success') => {
    const id = 'toast-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
    const safeDesc =
      typeof description === 'string'
        ? description
        : description != null
          ? (Array.isArray(description)
              ? description.map((item: any) => item?.msg || JSON.stringify(item)).join('; ')
              : typeof description === 'object' && description.msg
                ? description.msg
                : JSON.stringify(description))
          : undefined;

    set((state: any) => ({
      toasts: [...state.toasts, { id, title, description: safeDesc, type }],
    }));
    setTimeout(() => {
      get().removeToast(id);
    }, 3400);
  },
  removeToast: (id) =>
    set((state: any) => ({
      toasts: state.toasts.filter((t: ToastItem) => t.id !== id),
    })),
});
