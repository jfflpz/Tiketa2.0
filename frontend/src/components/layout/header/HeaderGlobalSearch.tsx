import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Search, X, ChevronRight, ArrowRight } from 'lucide-react';
import type { Ticket } from '../../../types/ticket';

export interface HeaderGlobalSearchProps {
  searchQuery: string;
  onSearchChange: (query: string) => void;
  tickets: Ticket[];
  onSelectTicket: (ticketId: string) => void;
  onViewQueue: () => void;
}

const getStatusBadge = (status: Ticket['status']) => {
  switch (status) {
    case 'OPEN':
      return 'bg-blue-50 text-blue-700 border-blue-200';
    case 'PROG':
      return 'bg-orange-50 text-orange-700 border-orange-200';
    case 'RESL':
      return 'bg-amber-50 text-amber-700 border-amber-200';
    case 'CLSD':
      return 'bg-zinc-100 text-zinc-600 border-zinc-200';
  }
};

const getPriorityBadge = (priority: Ticket['priority']) => {
  switch (priority) {
    case 'Critical':
      return 'bg-rose-50 text-rose-700 border-rose-200';
    case 'High':
      return 'bg-amber-50 text-amber-700 border-amber-200';
    case 'Medium':
      return 'bg-sky-50 text-sky-700 border-sky-200';
    case 'Low':
      return 'bg-zinc-100 text-zinc-600 border-zinc-200';
  }
};

export const HeaderGlobalSearch: React.FC<HeaderGlobalSearchProps> = ({
  searchQuery,
  onSearchChange,
  tickets,
  onSelectTicket,
  onViewQueue,
}) => {
  const [searchOpen, setSearchOpen] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSearchOpen(false);
      }
      if (
        (e.ctrlKey && e.key.toLowerCase() === 'k') ||
        (e.key === '/' &&
          document.activeElement?.tagName !== 'INPUT' &&
          document.activeElement?.tagName !== 'TEXTAREA')
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
        setSearchOpen(true);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return tickets.slice(0, 5);
    return tickets
      .filter(
        (t) =>
          t.ticketCode.toLowerCase().includes(q) ||
          t.requestor.toLowerCase().includes(q) ||
          t.task.toLowerCase().includes(q) ||
          t.location.toLowerCase().includes(q) ||
          t.department.toLowerCase().includes(q) ||
          (t.description && t.description.toLowerCase().includes(q))
      )
      .slice(0, 8);
  }, [tickets, searchQuery]);

  return (
    <div className="relative" ref={searchRef}>
      {/* Mobile Search Icon Toggle */}
      <button
        type="button"
        onClick={() => setSearchOpen((prev) => !prev)}
        className={`sm:hidden p-2 rounded-xl border transition-all duration-150 active:scale-95 ${
          searchOpen
            ? 'bg-orange-50 border-orange-200 text-orange-600 dark:bg-orange-950/40 dark:border-orange-800'
            : 'bg-surface border-transparent hover:border-line hover:bg-canvas text-ink-subtle hover:text-ink'
        }`}
        title="Search tickets"
        aria-label="Search tickets"
        aria-expanded={searchOpen}
      >
        <Search className="w-4 h-4" />
      </button>

      {/* Desktop Inline Search */}
      <div className="relative hidden sm:flex items-center">
        <Search className="w-3.5 h-3.5 text-ink-faint absolute left-3 pointer-events-none" />
        <input
          ref={searchInputRef}
          type="text"
          value={searchQuery}
          onFocus={() => setSearchOpen(true)}
          onChange={(e) => {
            onSearchChange(e.target.value);
            setSearchOpen(true);
          }}
          placeholder="Search tickets, names, hubs... ( / )"
          aria-label="Search tickets, names, and hubs"
          className="pl-9 pr-8 py-1.5 bg-canvas border border-line focus:border-orange-500 focus:bg-surface rounded-xl text-xs text-ink placeholder:text-ink-faint focus:outline-none w-52 md:w-64 lg:w-72 transition-all duration-150"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => {
              onSearchChange('');
              searchInputRef.current?.focus();
            }}
            className="absolute right-2.5 text-ink-faint hover:text-ink p-0.5 rounded-md transition-colors"
            title="Clear search"
            aria-label="Clear search"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {searchOpen && (
        <div className="fixed left-3 right-3 top-[56px] sm:absolute sm:left-0 sm:right-auto sm:top-full sm:mt-2 w-auto sm:w-[400px] max-w-none sm:max-w-[92vw] bg-surface rounded-2xl shadow-2xl border border-line overflow-hidden z-50 animate-fade-in">
          {/* Mobile Search Input inside Overlay */}
          <div className="sm:hidden p-2.5 bg-canvas border-b border-line flex items-center gap-2">
            <div className="relative flex-1 flex items-center">
              <Search className="w-3.5 h-3.5 text-ink-faint absolute left-3 pointer-events-none" />
              <input
                type="text"
                autoFocus
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Search code, name, or hub..."
                aria-label="Mobile search tickets"
                className="w-full pl-8 pr-7 py-1.5 bg-surface border border-line focus:border-orange-500 rounded-xl text-xs text-ink placeholder:text-ink-faint focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  className="absolute right-2 text-ink-faint hover:text-ink p-0.5"
                  aria-label="Clear mobile search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="px-4 py-2.5 bg-canvas border-b border-line flex items-center justify-between text-[11px] font-semibold text-ink-subtle">
            <div className="flex items-center gap-2">
              <span className="w-1 h-3 rounded-full bg-orange-500" />
              <span>
                {searchQuery.trim()
                  ? `Results for "${searchQuery}" (${searchResults.length})`
                  : 'Recent Active Tickets'}
              </span>
            </div>
            <span className="px-1.5 py-0.5 rounded bg-surface border border-line text-[10px] text-ink-faint font-mono">
              ESC
            </span>
          </div>

          <div className="max-h-80 overflow-y-auto p-2 space-y-1.5">
            {searchResults.length === 0 ? (
              <div className="p-6 text-center text-xs text-ink-subtle">
                <Search className="w-6 h-6 mx-auto mb-2 text-ink-faint" />
                <p className="font-bold text-ink">No matching tickets found</p>
                <p className="text-[11px] mt-1 text-ink-subtle">
                  Try searching by ticket code (e.g. T-2610), requestor, or terminal hub.
                </p>
              </div>
            ) : (
              searchResults.map((ticket) => (
                <button
                  key={ticket.id}
                  type="button"
                  onClick={() => {
                    onSelectTicket(ticket.id);
                    setSearchOpen(false);
                  }}
                  className="w-full text-left p-2.5 rounded-xl bg-canvas/50 hover:bg-orange-50/50 dark:hover:bg-zinc-800/60 border border-line hover:border-orange-200 transition-all duration-150 flex items-start gap-2.5 group"
                >
                  <div className="mt-0.5 shrink-0">
                    <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded-md bg-surface border border-line text-ink group-hover:bg-orange-500 group-hover:text-white group-hover:border-orange-500 transition-colors shrink-0 whitespace-nowrap">
                      {ticket.ticketCode}
                    </span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-bold text-ink truncate group-hover:text-orange-600 transition-colors">
                        {ticket.task}
                      </span>
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.2 rounded-md border ${getStatusBadge(
                          ticket.status
                        )}`}
                      >
                        {ticket.status}
                      </span>
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.2 rounded-md border ${getPriorityBadge(
                          ticket.priority
                        )}`}
                      >
                        {ticket.priority}
                      </span>
                    </div>
                    <p className="text-[11px] text-ink-subtle mt-0.5 truncate">
                      {ticket.requestor} • {ticket.location} • {ticket.department}
                    </p>
                    {ticket.description && (
                      <p className="text-[11px] text-ink-faint mt-1 line-clamp-1">
                        {ticket.description}
                      </p>
                    )}
                  </div>
                  <ChevronRight className="w-4 h-4 text-ink-faint group-hover:text-orange-500 shrink-0 self-center transition-colors" />
                </button>
              ))
            )}
          </div>

          {searchQuery.trim() && (
            <div className="px-4 py-2.5 bg-canvas border-t border-line flex items-center justify-between text-[11px]">
              <span className="text-ink-subtle">Showing top matches</span>
              <button
                type="button"
                onClick={() => {
                  onViewQueue();
                  setSearchOpen(false);
                }}
                className="text-orange-600 hover:text-orange-700 font-bold flex items-center gap-1 press-fx"
              >
                View in Ticket Queue <ArrowRight className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
