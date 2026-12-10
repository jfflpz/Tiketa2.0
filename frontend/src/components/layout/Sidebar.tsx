// @spec UI-LAYOUT-01: Nexora Categorized Dark Sidebar (#111315) with 4-Tier Role Layouts & Mobile Drawer
import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  Home,
  Inbox,
  Wrench,
  BookOpen,
  FileSpreadsheet,
  Building2,
  Users,
  BarChart3,
  CalendarDays,
  HardDrive,
  Tags,
  X,
  PanelLeftClose,
  PanelLeftOpen,
  LogOut,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import type { StaffRole, ActiveView } from '../../store/slices/uiSlice';
import { getAllowedViewsForUser } from '../../utils/permissions';

export const Sidebar: React.FC = () => {
  const currentUser = useAppStore((state) => state.currentUser);
  const activeView = useAppStore((state) => state.activeView);
  const setActiveView = useAppStore((state) => state.setActiveView);
  const sidebarCollapsed = useAppStore((state) => state.sidebarCollapsed);
  const toggleSidebar = useAppStore((state) => state.toggleSidebar);
  const mobileSidebarOpen = useAppStore((state) => state.mobileSidebarOpen);
  const setMobileSidebarOpen = useAppStore((state) => state.setMobileSidebarOpen);
  const openLogoutModal = useAppStore((state) => state.openLogoutModal);
  const tickets = useAppStore((state) => state.tickets);

  const role: StaffRole = currentUser?.role ?? 'it';
  const allowedViews = getAllowedViewsForUser(currentUser);
  const isAdmin = role === 'admin';
  const isSupervisor = role === 'supervisor';
  const isIntern = role === 'intern';
  const isIT = role === 'it';

  // Badge count for active tickets
  const activeTicketsCount = tickets.filter((t) => t.status !== 'CLSD').length;

  // Close mobile drawer on Escape key or when window is resized to desktop
  useEffect(() => {
    if (!mobileSidebarOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileSidebarOpen(false);
      }
    };
    const handleResize = () => {
      if (window.innerWidth >= 768) {
        setMobileSidebarOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleResize);
    };
  }, [mobileSidebarOpen, setMobileSidebarOpen]);

  const handleBrandClick = () => {
    if (isAdmin || isSupervisor) {
      setActiveView('reports');
    } else if (isIntern) {
      setActiveView('workbench');
    } else {
      setActiveView('overview');
    }
  };

  const renderNavButton = (
    view: ActiveView,
    label: string,
    Icon: React.ElementType,
    _iconColor: string,
    isDrawer: boolean = false,
    badge?: number | string
  ) => {
    if (!allowedViews.includes(view)) return null;
    const isActive = activeView === view || (view === 'reports' && activeView === 'analytics');
    const showText = isDrawer || !sidebarCollapsed;

    return (
      <button
        type="button"
        onClick={() => {
          setActiveView(view);
          if (isDrawer) {
            setMobileSidebarOpen(false);
          }
        }}
        className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs transition-all duration-150 press-fx ${
          isActive
            ? 'bg-orange-50 text-orange-600 border border-orange-200/80 font-semibold shadow-2xs dark:bg-orange-500/15 dark:text-orange-400 dark:border-orange-500/30'
            : 'text-ink-subtle hover:text-ink hover:bg-canvas font-medium dark:text-zinc-400 dark:hover:text-white dark:hover:bg-white/5 border border-transparent'
        }`}
        title={label}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <Icon
            className={`w-4 h-4 shrink-0 transition-colors ${
              isActive
                ? 'text-orange-600 dark:text-orange-400'
                : 'text-zinc-600 dark:text-zinc-400'
            }`}
          />
          {showText && <span className="truncate">{label}</span>}
        </div>
        {showText && badge !== undefined && (
          <span
            className={`px-2 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${
              isActive
                ? 'bg-orange-500 text-white'
                : 'bg-orange-100 text-orange-700 dark:bg-zinc-800 dark:text-zinc-300'
            }`}
          >
            {badge}
          </span>
        )}
      </button>
    );
  };

  const renderNavSections = (isDrawer: boolean) => (
    <>
      {/* TIER 1: INTERN NAVIGATION LAYOUT */}
      {isIntern && (
        <>
          <div className="space-y-1.5">
            {(isDrawer || !sidebarCollapsed) && (
              <div className="px-2.5 text-[10px] font-bold uppercase tracking-widest text-ink-faint">
                MY DASHBOARD
              </div>
            )}
            {renderNavButton('overview', 'Personal KPIs', Home, 'text-orange-400', isDrawer)}
          </div>

          <div className="space-y-1.5">
            {(isDrawer || !sidebarCollapsed) && (
              <div className="px-2.5 text-[10px] font-bold uppercase tracking-widest text-ink-faint">
                ACTIVE WORKBENCH
              </div>
            )}
            {renderNavButton('workbench', 'My Assigned Workbench', Wrench, 'text-orange-400', isDrawer)}
            {renderNavButton('calendar', 'Shared Calendar', CalendarDays, 'text-sky-400', isDrawer)}
            {renderNavButton('assets', 'Asset Registry', HardDrive, 'text-teal-400', isDrawer)}
          </div>

          <div className="space-y-1.5">
            {(isDrawer || !sidebarCollapsed) && (
              <div className="px-2.5 text-[10px] font-bold uppercase tracking-widest text-ink-faint">
                KNOWLEDGE &amp; LOGS
              </div>
            )}
            {renderNavButton('notes', 'Saved Repair Notes', BookOpen, 'text-amber-400', isDrawer)}
            {renderNavButton('joblogs', 'My Job Logs', FileSpreadsheet, 'text-emerald-400', isDrawer)}
          </div>
        </>
      )}

      {/* TIER 2: IT SUPPORT SPECIALIST */}
      {isIT && (
        <>
          <div className="space-y-1.5">
            {(isDrawer || !sidebarCollapsed) && (
              <div className="px-2.5 text-[10px] font-bold uppercase tracking-widest text-ink-faint">
                MY DASHBOARD
              </div>
            )}
            {renderNavButton('overview', 'Personal KPIs', Home, 'text-orange-400', isDrawer)}
            {renderNavButton('joblogs', 'Job Logs', FileSpreadsheet, 'text-emerald-400', isDrawer)}
          </div>

          <div className="space-y-1.5">
            {(isDrawer || !sidebarCollapsed) && (
              <div className="px-2.5 text-[10px] font-bold uppercase tracking-widest text-ink-faint">
                REPAIR OPERATIONS
              </div>
            )}
            {renderNavButton('tickets', 'Active Tickets', Inbox, 'text-sky-400', isDrawer, activeTicketsCount)}
            {renderNavButton('workbench', 'My Active Workbench', Wrench, 'text-orange-400', isDrawer)}
            {renderNavButton('calendar', 'Shared Calendar', CalendarDays, 'text-sky-400', isDrawer)}
            {renderNavButton('assets', 'Asset Registry', HardDrive, 'text-teal-400', isDrawer)}
            {renderNavButton('terminals', 'Locations', Building2, 'text-teal-400', isDrawer)}
          </div>

          <div className="space-y-1.5">
            {(isDrawer || !sidebarCollapsed) && (
              <div className="px-2.5 text-[10px] font-bold uppercase tracking-widest text-ink-faint">
                KNOWLEDGE BASE
              </div>
            )}
            {renderNavButton('notes', 'Saved Repair Notes', BookOpen, 'text-amber-400', isDrawer)}
          </div>
        </>
      )}

      {/* TIER 3: SUPERVISOR NAVIGATION */}
      {isSupervisor && (
        <>
          <div className="space-y-1.5">
            {(isDrawer || !sidebarCollapsed) && (
              <div className="px-2.5 text-[10px] font-bold uppercase tracking-widest text-ink-faint">
                OPERATIONAL REPORTS
              </div>
            )}
            {renderNavButton('reports', 'Standard Reports', BarChart3, 'text-amber-400', isDrawer)}
            {renderNavButton('tickets', 'Active Tickets', Inbox, 'text-sky-400', isDrawer, activeTicketsCount)}
            {renderNavButton('calendar', 'Shared Calendar', CalendarDays, 'text-sky-400', isDrawer)}
            {renderNavButton('assets', 'Asset Registry', HardDrive, 'text-teal-400', isDrawer)}
          </div>

          <div className="space-y-1.5">
            {(isDrawer || !sidebarCollapsed) && (
              <div className="px-2.5 text-[10px] font-bold uppercase tracking-widest text-ink-faint">
                GOVERNANCE &amp; AUDIT
              </div>
            )}
            {renderNavButton('terminals', 'Locations', Building2, 'text-teal-400', isDrawer)}
            {renderNavButton('team', 'IT Team & Accounts', Users, 'text-emerald-400', isDrawer)}
            {renderNavButton('categories', 'Category Catalog', Tags, 'text-amber-400', isDrawer)}
            {renderNavButton('joblogs', 'Job Logs', FileSpreadsheet, 'text-emerald-400', isDrawer)}
          </div>
        </>
      )}

      {/* TIER 4: SYSTEM ADMINISTRATOR */}
      {isAdmin && (
        <>
          <div className="space-y-1">
            {(isDrawer || !sidebarCollapsed) && (
              <div className="px-2.5 text-[10px] font-bold uppercase tracking-widest text-ink-faint">
                OPERATIONS
              </div>
            )}
            {renderNavButton('overview', 'Personal KPIs', Home, 'text-orange-500', isDrawer)}
            {renderNavButton('tickets', 'Active Tickets', Inbox, 'text-sky-500', isDrawer, activeTicketsCount)}
            {renderNavButton('workbench', 'My Active Workbench', Wrench, 'text-orange-500', isDrawer)}
            {renderNavButton('calendar', 'Shared Calendar', CalendarDays, 'text-sky-500', isDrawer)}
          </div>

          <div className="space-y-1">
            {(isDrawer || !sidebarCollapsed) && (
              <div className="px-2.5 text-[10px] font-bold uppercase tracking-widest text-ink-faint">
                INVENTORY &amp; KNOWLEDGE
              </div>
            )}
            {renderNavButton('assets', 'Asset Registry', HardDrive, 'text-teal-500', isDrawer)}
            {renderNavButton('terminals', 'Locations', Building2, 'text-teal-500', isDrawer)}
            {renderNavButton('notes', 'Saved Repair Notes', BookOpen, 'text-amber-500', isDrawer)}
          </div>

          <div className="space-y-1">
            {(isDrawer || !sidebarCollapsed) && (
              <div className="px-2.5 text-[10px] font-bold uppercase tracking-widest text-ink-faint">
                REPORTS &amp; GOVERNANCE
              </div>
            )}
            {renderNavButton('reports', 'Standard Reports', BarChart3, 'text-amber-500', isDrawer)}
            {renderNavButton('joblogs', 'Job Logs', FileSpreadsheet, 'text-emerald-500', isDrawer)}
            {renderNavButton('team', 'IT Team & Accounts', Users, 'text-emerald-500', isDrawer)}
            {renderNavButton('categories', 'Category Catalog', Tags, 'text-amber-500', isDrawer)}
          </div>
        </>
      )}
    </>
  );

  return (
    <>
      {/* 1. Desktop & Tablet Static Sidebar (Hidden on mobile < md) */}
      <aside
        className={`hidden md:flex ${
          sidebarCollapsed ? 'w-[76px]' : 'w-[248px]'
        } shrink-0 bg-surface text-ink dark:bg-[#111315] dark:text-zinc-300 flex-col justify-between transition-all duration-200 select-none z-20 border-r border-line dark:border-zinc-800/80`}
      >
        <div className="p-3.5 space-y-5 overflow-y-auto flex-1">
          {/* Clean Brand Header + Embedded Minimize/Maximize Toggle */}
          <div
            className={`flex items-center pt-1 ${
              sidebarCollapsed ? 'flex-col gap-2.5' : 'justify-between gap-2 px-1.5'
            }`}
          >
            <div
              onClick={handleBrandClick}
              className="flex items-center gap-2 cursor-pointer group min-w-0"
            >
              {sidebarCollapsed ? (
                <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 hover:scale-105 transition-transform">
                  <img src="/logo-mark.svg" alt="Tiketa" className="w-8 h-8 object-contain" />
                </div>
              ) : (
                <div className="flex items-center gap-2 min-w-0 py-0.5">
                  <img src="/logo-light.svg" alt="Tiketa" className="h-7 w-auto object-contain object-left dark:hidden shrink-0" />
                  <img src="/logo-dark.svg" alt="Tiketa" className="h-7 w-auto object-contain object-left hidden dark:block shrink-0" />
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={toggleSidebar}
              aria-label={sidebarCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
              title={sidebarCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
              className="w-7 h-7 rounded-lg bg-canvas hover:bg-line-subtle border border-line text-zinc-600 dark:text-zinc-300 flex items-center justify-center transition-colors press-fx shrink-0"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="w-3.5 h-3.5" />
              ) : (
                <PanelLeftClose className="w-3.5 h-3.5" />
              )}
            </button>
          </div>

          {renderNavSections(false)}
        </div>

        {/* Bottom Logout Footer (replaces IT Admin profile card) */}
        <div className="p-3 border-t border-line dark:border-zinc-800/80">
          <button
            type="button"
            onClick={() => openLogoutModal?.()}
            className={`w-full flex items-center ${
              sidebarCollapsed ? 'justify-center px-2' : 'justify-center gap-2 px-3'
            } py-2 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-950/70 text-rose-700 dark:text-rose-300 border border-rose-200/70 dark:border-rose-900/50 text-xs font-bold transition-colors press-fx`}
            title="Log Out"
            aria-label="Log Out"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            {!sidebarCollapsed && <span>Log Out</span>}
          </button>
        </div>
      </aside>

      {/* 2. Mobile Responsive Slide-Over Drawer (Only rendered on mobile when open) */}
      {mobileSidebarOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="md:hidden fixed inset-0 z-[100] flex">
            {/* Dimmed Backdrop Overlay */}
            <div
              className="fixed inset-0 bg-black/50 backdrop-blur-xs transition-opacity duration-200"
              onClick={(e) => {
                e.stopPropagation();
                setMobileSidebarOpen(false);
              }}
              aria-hidden="true"
            />

            {/* Slide-In Responsive Drawer */}
            <aside
              className="relative w-[280px] max-w-[85vw] h-full bg-surface text-ink dark:bg-[#111315] dark:text-zinc-300 flex flex-col justify-between shadow-2xl border-r border-line dark:border-zinc-800/80 select-none z-[101] animate-drawer-in"
              role="dialog"
              aria-modal="true"
              aria-label="Mobile Navigation Drawer"
            >
              {/* Header with Logo and Close Button */}
              <div className="p-4 border-b border-line dark:border-zinc-800/80 flex items-center justify-between shrink-0">
                <div
                  onClick={() => {
                    handleBrandClick();
                    setMobileSidebarOpen(false);
                  }}
                  className="flex items-center gap-2.5 cursor-pointer group"
                >
                  <img src="/logo-light.svg" alt="Tiketa" className="h-7 w-auto object-contain object-left dark:hidden shrink-0" />
                  <img src="/logo-dark.svg" alt="Tiketa" className="h-7 w-auto object-contain object-left hidden dark:block shrink-0" />
                </div>
                <button
                  type="button"
                  onClick={() => setMobileSidebarOpen(false)}
                  className="w-8 h-8 rounded-lg bg-canvas hover:bg-line-subtle text-ink-subtle hover:text-ink dark:bg-zinc-800/80 dark:hover:bg-zinc-700 dark:text-zinc-400 dark:hover:text-white flex items-center justify-center transition-all active:scale-95"
                  aria-label="Close Navigation"
                  title="Close Navigation"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Categorized Navigation List */}
              <div className="p-4 space-y-5 overflow-y-auto flex-1">
                {renderNavSections(true)}
              </div>

              <div className="p-3 border-t border-line dark:border-zinc-800/80">
                <button
                  type="button"
                  onClick={() => {
                    setMobileSidebarOpen(false);
                    openLogoutModal?.();
                  }}
                  className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200/70 text-xs font-bold transition-colors press-fx"
                >
                  <LogOut className="w-3.5 h-3.5 shrink-0" />
                  <span>Log Out</span>
                </button>
              </div>
            </aside>
          </div>,
          document.body
        )}
    </>
  );
};
