// @spec UI-LAYOUT-02: Nexora White Top Header with Functional Search, Notifications, Messages & Profile
import React, { useState, useEffect } from 'react';
import { Menu, Maximize2, Minimize2, ChevronRight, Sun, Moon } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import type { ActiveView } from '../../store/slices/uiSlice';
import type { Ticket } from '../../types/ticket';
import { HeaderGlobalSearch } from './header/HeaderGlobalSearch';
import { HeaderNotificationsPopover } from './header/HeaderNotificationsPopover';
import { HeaderMessagesPopover } from './header/HeaderMessagesPopover';
import { HeaderProfilePopover } from './header/HeaderProfilePopover';

const VIEW_BREADCRUMB_LABELS: Record<ActiveView, string> = {
  overview: 'Dashboard',
  tickets: 'Active Tickets',
  workbench: 'My Active Workbench',
  calendar: 'Shared Calendar',
  assets: 'Asset Registry',
  notes: 'Saved Repair Notes',
  joblogs: 'Job Logs',
  terminals: 'Locations',
  team: 'IT Team & Accounts',
  categories: 'Category Catalog',
  analytics: 'Analytics',
  reports: 'Standard Reports',
};

export const TopHeader: React.FC = () => {
  const currentUser = useAppStore((state) => state.currentUser);
  const toggleSidebar = useAppStore((state) => state.toggleSidebar);
  const toggleMobileSidebar = useAppStore((state) => state.toggleMobileSidebar);
  const searchQuery = useAppStore((state) => state.searchQuery);
  const setSearchQuery = useAppStore((state) => state.setSearchQuery);
  const tickets = useAppStore((state) => state.tickets);
  const setSelectedTicketId = useAppStore((state) => state.setSelectedTicketId);
  const activeView = useAppStore((state) => state.activeView);
  const setActiveView = useAppStore((state) => state.setActiveView);
  const theme = useAppStore((state) => state.theme);
  const toggleTheme = useAppStore((state) => state.toggleTheme);
  const claimTicket = useAppStore((state) => state.claimTicket);
  const copyTicketShareLink = useAppStore((state) => state.copyTicketShareLink);
  const openLogoutModal = useAppStore((state) => state.openLogoutModal);
  const addToast = useAppStore((state) => state.addToast);

  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, []);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  };

  const handleClaimAndChat = (e: React.MouseEvent, ticket: Ticket) => {
    e.stopPropagation();
    claimTicket(ticket.id, currentUser?.name, currentUser?.id);
    setSelectedTicketId(ticket.id);
    addToast('Ticket Claimed', `You claimed ${ticket.ticketCode} (${ticket.task})`, 'success');
  };

  const handleCopyVerification = async (ticketCode: string) => {
    await copyTicketShareLink(ticketCode);
    addToast('Link Copied', `Employee verification URL copied for ${ticketCode}`, 'success');
  };

  const handleNavToggle = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    const isMobile =
      typeof window !== 'undefined' &&
      (window.innerWidth < 768 ||
        (typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 767px)').matches));
    if (isMobile) {
      toggleMobileSidebar();
    } else {
      toggleSidebar();
    }
  };

  return (
    <header className="h-12 bg-surface border-b border-line px-3 sm:px-5 flex items-center justify-between gap-2 sm:gap-4 shrink-0 z-30 relative transition-colors duration-200">
      {/* Left: Mobile-only Drawer Toggle + Slim Breadcrumb ("Tiketa > Dashboard") */}
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          onClick={handleNavToggle}
          className="md:hidden w-8 h-8 rounded-lg bg-orange-500 hover:bg-orange-600 active:scale-95 text-white flex items-center justify-center shadow-xs transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-orange-500/50 shrink-0"
          aria-label="Toggle Navigation"
          title="Toggle Navigation"
        >
          <Menu className="w-4 h-4 stroke-[2.5]" />
        </button>

        <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs min-w-0">
          <button
            type="button"
            onClick={() => setActiveView('overview')}
            className="font-semibold text-ink-subtle hover:text-orange-600 transition-colors"
          >
            Tiketa
          </button>
          <ChevronRight className="w-3.5 h-3.5 text-ink-faint shrink-0" />
          <span className="font-bold text-ink truncate">
            {VIEW_BREADCRUMB_LABELS[activeView] ?? 'Dashboard'}
          </span>
        </nav>
      </div>

      {/* Right Controls: Search, Notifications, Messages, Theme Toggle, Fullscreen, Profile */}
      <div className="flex items-center gap-2 sm:gap-2.5">
        {/* 1. Global Search */}
        <HeaderGlobalSearch
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          tickets={tickets}
          onSelectTicket={setSelectedTicketId}
          onViewQueue={() => setActiveView('tickets')}
        />

        

        {/* 3. Notification Bell (Only for operational triage staff) */}
        {currentUser?.role !== 'supervisor' && (
          <HeaderNotificationsPopover
            tickets={tickets}
            onSelectTicket={setSelectedTicketId}
            onViewAllInQueue={() => setActiveView('tickets')}
            onCopyShareLink={handleCopyVerification}
          />
        )}

        {/* 4. Messages / Dispatches Icon (Only for operational triage staff) */}
        {currentUser?.role !== 'supervisor' && (
          <HeaderMessagesPopover
            tickets={tickets}
            onSelectTicket={setSelectedTicketId}
            onClaimAndChat={handleClaimAndChat}
          />
        )}

        {/* 5. Light / Dark Mode Toggle */}
        <button
          type="button"
          onClick={toggleTheme}
          className="p-2 rounded-lg hover:bg-canvas text-ink-subtle hover:text-ink transition-colors active:scale-95"
          title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          aria-label={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
        >
          {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
        </button>

        {/* 6. Fullscreen Toggle */}
        <button
          type="button"
          onClick={toggleFullscreen}
          className="hidden lg:flex p-2 rounded-lg hover:bg-canvas text-ink-subtle hover:text-ink transition-colors active:scale-95"
          title={isFullscreen ? 'Exit Fullscreen' : 'Toggle Fullscreen'}
          aria-label="Toggle Fullscreen"
        >
          {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
        </button>

        <div className="h-5 w-[1px] bg-line hidden sm:block" />

        {/* 6. Staff Profile Popover */}
        <HeaderProfilePopover
          currentUser={currentUser}
          onSignOut={openLogoutModal}
        />
      </div>
    </header>
  );
};
