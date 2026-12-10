import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Mail, MessageSquare, CheckCircle2 } from 'lucide-react';
import type { Ticket } from '../../../types/ticket';
import { formatStandardTime } from '../../../utils/timeFormat';

export interface HeaderMessagesPopoverProps {
  tickets: Ticket[];
  onSelectTicket: (ticketId: string) => void;
  onClaimAndChat: (e: React.MouseEvent, ticket: Ticket) => void;
}

export const HeaderMessagesPopover: React.FC<HeaderMessagesPopoverProps> = ({
  tickets,
  onSelectTicket,
  onClaimAndChat,
}) => {
  const [mailOpen, setMailOpen] = useState(false);
  const [mailTab, setMailTab] = useState<'chats' | 'unassigned'>('chats');
  const mailRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (mailRef.current && !mailRef.current.contains(e.target as Node)) {
        setMailOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMailOpen(false);
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const ticketsWithMessages = useMemo(
    () => tickets.filter((t) => t.messages && t.messages.length > 0),
    [tickets]
  );

  const unassignedTickets = useMemo(
    () => tickets.filter((t) => t.status === 'OPEN' && !t.workedBy),
    [tickets]
  );

  const totalMailCount = ticketsWithMessages.length + unassignedTickets.length;

  return (
    <div className="relative" ref={mailRef}>
      <button
        type="button"
        onClick={() => setMailOpen(!mailOpen)}
        className={`relative p-2 rounded-xl border transition-all duration-150 active:scale-95 ${
          mailOpen
            ? 'bg-orange-50 border-orange-200 text-orange-600 dark:bg-orange-950/40 dark:border-orange-800'
            : 'bg-surface border-transparent hover:border-line hover:bg-canvas text-ink-subtle hover:text-ink'
        }`}
        title="Messages & Unassigned Dispatch Pool"
        aria-label="Messages and Dispatches"
      >
        <Mail className="w-4 h-4" />
        {totalMailCount > 0 && (
          <span className="px-1 min-w-[16px] h-4 rounded-full bg-orange-500 text-white text-[10px] font-bold flex items-center justify-center absolute -top-0.5 -right-0.5 shadow-xs tabular-nums">
            {totalMailCount}
          </span>
        )}
      </button>

      {mailOpen && (
        <div className="fixed left-3 right-3 top-[56px] sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 w-auto sm:w-96 max-w-none sm:max-w-[92vw] bg-surface rounded-2xl shadow-2xl border border-line overflow-hidden z-50 animate-fade-in">
          <div className="px-4 py-3 bg-canvas border-b border-line flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="w-1 h-3.5 rounded-full bg-orange-500" />
              <span className="text-xs font-bold text-ink">Messages &amp; Dispatches</span>
            </div>
            <span className="text-[11px] font-medium text-ink-faint">Click to reply</span>
          </div>

          <div className="p-2 bg-surface border-b border-line-subtle">
            <div className="grid grid-cols-2 p-1 bg-canvas rounded-xl border border-line text-xs font-semibold gap-1">
              <button
                type="button"
                onClick={() => setMailTab('chats')}
                className={`py-1.5 rounded-lg text-center transition-all duration-150 ${
                  mailTab === 'chats'
                    ? 'bg-orange-500 text-white shadow-2xs font-bold'
                    : 'text-ink-subtle hover:text-ink'
                }`}
              >
                Active Chats ({ticketsWithMessages.length})
              </button>
              <button
                type="button"
                onClick={() => setMailTab('unassigned')}
                className={`py-1.5 rounded-lg text-center transition-all duration-150 ${
                  mailTab === 'unassigned'
                    ? 'bg-orange-500 text-white shadow-2xs font-bold'
                    : 'text-ink-subtle hover:text-ink'
                }`}
              >
                Unassigned ({unassignedTickets.length})
              </button>
            </div>
          </div>

          <div className="max-h-80 overflow-y-auto p-2 space-y-1.5">
            {mailTab === 'chats' ? (
              ticketsWithMessages.length === 0 ? (
                <div className="p-7 text-center">
                  <div className="w-10 h-10 rounded-xl bg-canvas border border-line text-ink-faint flex items-center justify-center mx-auto mb-2.5">
                    <MessageSquare className="w-5 h-5" />
                  </div>
                  <p className="text-xs font-bold text-ink">No active chat messages</p>
                  <p className="text-[11px] text-ink-subtle mt-0.5">
                    Employee conversations will appear here in real-time.
                  </p>
                </div>
              ) : (
                ticketsWithMessages.map((t) => {
                  const lastMsg = t.messages![t.messages!.length - 1];
                  const isEmployee = lastMsg.senderRole === 'employee';
                  return (
                    <button
                      type="button"
                      key={t.id}
                      onClick={() => {
                        onSelectTicket(t.id);
                        setMailOpen(false);
                      }}
                      className="w-full text-left p-2.5 rounded-xl bg-canvas/50 hover:bg-orange-50/50 dark:hover:bg-zinc-800/60 border border-line hover:border-orange-200 transition-all duration-150 cursor-pointer flex items-start gap-2.5 group"
                    >
                      <div className="w-8 h-8 rounded-xl bg-surface border border-line flex items-center justify-center shrink-0 mt-0.5">
                        <span className="text-xs font-bold text-ink-muted">
                          {lastMsg.senderName.slice(0, 2).toUpperCase()}
                        </span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-xs font-bold text-ink truncate">
                            {lastMsg.senderName}
                          </span>
                          <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-surface border border-line text-ink group-hover:bg-orange-500 group-hover:text-white group-hover:border-orange-500 transition-colors shrink-0 whitespace-nowrap">
                            {t.ticketCode}
                          </span>
                        </div>
                        <p className="text-[11px] text-ink-muted mt-0.5 line-clamp-2">
                          {lastMsg.message}
                        </p>
                        <div className="flex items-center justify-between gap-1 mt-1 text-[10px] text-ink-faint">
                          <span>
                            {isEmployee ? 'Requestor' : 'IT Support'} • {t.location}
                          </span>
                          <span>{lastMsg.timestamp}</span>
                        </div>
                      </div>
                    </button>
                  );
                })
              )
            ) : unassignedTickets.length === 0 ? (
              <div className="p-7 text-center">
                <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 flex items-center justify-center mx-auto mb-2.5">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <p className="text-xs font-bold text-ink">Queue is clear</p>
                <p className="text-[11px] text-ink-subtle mt-0.5">
                  All submitted tickets have been claimed by technicians.
                </p>
              </div>
            ) : (
              unassignedTickets.map((t) => (
                <div
                  key={t.id}
                  className="p-2.5 rounded-xl bg-canvas/50 hover:bg-orange-50/50 dark:hover:bg-zinc-800/60 border border-line hover:border-orange-200 transition-all duration-150 flex items-start justify-between gap-2 group"
                >
                  <button
                    type="button"
                    className="min-w-0 flex-1 cursor-pointer text-left"
                    onClick={() => {
                      onSelectTicket(t.id);
                      setMailOpen(false);
                    }}
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-surface border border-line text-ink group-hover:bg-orange-500 group-hover:text-white group-hover:border-orange-500 transition-colors shrink-0 whitespace-nowrap">
                        {t.ticketCode}
                      </span>
                      <span className="font-bold text-xs text-ink truncate">{t.task}</span>
                    </div>
                    <p className="text-[11px] text-ink-subtle mt-1 truncate">
                      {t.requestor} • {t.location} ({t.department})
                    </p>
                    <p className="text-[10px] text-ink-faint mt-0.5">
                      Opened at {formatStandardTime(t.timeStarted)} • {t.priority} Priority
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      onClaimAndChat(e, t);
                      setMailOpen(false);
                    }}
                    className="px-2.5 py-1.5 rounded-xl bg-orange-500 hover:bg-orange-600 active:scale-95 text-white text-[11px] font-bold shrink-0 transition-all shadow-2xs"
                  >
                    Claim &amp; Chat
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
