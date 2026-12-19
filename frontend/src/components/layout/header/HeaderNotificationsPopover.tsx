import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  Bell,
  BellRing,
  CheckCircle2,
  Clock,
  Flame,
  Copy,
  Check,
  ChevronRight,
  PauseCircle,
} from 'lucide-react';
import { useAppStore } from '../../../store/useAppStore';
import { notificationsApi } from '../../../api/client';
import {
  disableWebPush,
  enableWebPush,
  getCurrentPushEndpoint,
  isWebPushSupported,
} from '../../../utils/webPush';
import type { Ticket } from '../../../types/ticket';

export interface HeaderNotificationsPopoverProps {
  tickets: Ticket[];
  onSelectTicket: (ticketId: string) => void;
  onViewAllInQueue: () => void;
  onCopyShareLink: (ticketCode: string) => Promise<void | boolean | { success: boolean }>;
}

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

export const HeaderNotificationsPopover: React.FC<HeaderNotificationsPopoverProps> = ({
  tickets,
  onSelectTicket,
  onViewAllInQueue,
  onCopyShareLink,
}) => {
  const currentUser = useAppStore((s) => s.currentUser);
  const addToast = useAppStore((s) => s.addToast);
  const [notifOpen, setNotifOpen] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [pushAvailable, setPushAvailable] = useState(false);
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const notifRef = useRef<HTMLDivElement>(null);
  const alertedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!currentUser || !isWebPushSupported()) return;
    let cancelled = false;
    (async () => {
      try {
        const [keyInfo, endpoint] = await Promise.all([
          notificationsApi.getVapidPublicKey(),
          getCurrentPushEndpoint(),
        ]);
        if (!cancelled) {
          setPushAvailable(Boolean(keyInfo.enabled && keyInfo.public_key));
          setPushSubscribed(Boolean(endpoint));
        }
      } catch {
        // Keep push toggle hidden when offline or unconfigured.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [currentUser]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setNotifOpen(false);
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const pendingVerifications = useMemo(
    () => tickets.filter((t) => t.status === 'RESL'),
    [tickets]
  );

  const priorityAlerts = useMemo(
    () =>
      tickets.filter(
        (t) =>
          (t.priority === 'Critical' || t.priority === 'High') &&
          t.status !== 'CLSD' &&
          t.status !== 'RESL'
      ),
    [tickets]
  );

  const pausedReminders = useMemo(() => {
    if (!currentUser?.id) return [];
    return tickets
      .filter((t) => {
        if (t.status !== 'PROG' || !t.isPaused || !t.pausedAt) return false;
        const ownerId = t.assigned_tech_id || t.workedById;
        if (ownerId !== currentUser.id) return false;
        const pausedMs = Date.parse(t.pausedAt);
        return !Number.isNaN(pausedMs) && nowMs - pausedMs >= 30 * 60_000;
      })
      .map((t) => {
        const mins = Math.floor((nowMs - Date.parse(t.pausedAt!)) / 60_000);
        return { ticket: t, mins, level: mins >= 60 ? '60m' : '30m' as const };
      });
  }, [tickets, currentUser?.id, nowMs]);

  useEffect(() => {
    for (const { ticket, level } of pausedReminders) {
      const key = `${ticket.id}:${level}`;
      if (alertedRef.current.has(key)) continue;
      alertedRef.current.add(key);
      const label = level === '60m' ? '1 hour' : '30 minutes';
      addToast(
        `Paused Job Reminder (${ticket.ticketCode})`,
        `This job has been paused for ${label}. Resume or resolve it when ready.`,
        'warning'
      );
      if (
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'granted' &&
        !pushSubscribed
      ) {
        try {
          new Notification(`Tiketa ${ticket.ticketCode} paused for ${label}`, {
            body: 'Open your workbench to resume or resolve this job.',
            tag: `pause-${ticket.ticketCode}-${level}`,
          });
        } catch {
          // Ignore environments that block direct Notification constructor.
        }
      }
    }
  }, [pausedReminders, addToast, pushSubscribed]);

  const totalNotifCount =
    pendingVerifications.length + priorityAlerts.length + pausedReminders.length;

  const handleTogglePush = async () => {
    setPushBusy(true);
    try {
      if (pushSubscribed) {
        await disableWebPush();
        setPushSubscribed(false);
        addToast('Push Disabled', 'Browser/phone push reminders turned off.', 'info');
      } else {
        const res = await enableWebPush();
        if (res.ok) {
          setPushSubscribed(true);
          addToast('Push Enabled', 'You will receive paused-job alerts even when closed.', 'success');
        } else {
          addToast('Push Unavailable', res.reason || 'Unable to enable push notifications.', 'warning');
        }
      }
    } catch {
      addToast('Push Error', 'Could not update push notification settings.', 'warning');
    } finally {
      setPushBusy(false);
    }
  };

  const handleCopy = async (e: React.MouseEvent, code: string) => {
    e.stopPropagation();
    const res = await onCopyShareLink(code);
    const succeeded =
      typeof res === 'object' && res !== null ? res.success !== false : res !== false;
    if (succeeded) {
      setCopiedCode(code);
      setTimeout(() => setCopiedCode(null), 2000);
    }
  };

  return (
    <div className="relative" ref={notifRef}>
      <button
        type="button"
        onClick={() => setNotifOpen(!notifOpen)}
        className={`relative p-2 rounded-xl border transition-all duration-150 active:scale-95 ${
          notifOpen
            ? 'bg-orange-50 border-orange-200 text-orange-600 dark:bg-orange-950/40 dark:border-orange-800'
            : 'bg-surface border-transparent hover:border-line hover:bg-canvas text-ink-subtle hover:text-ink'
        }`}
        title="Notifications & Verification Alerts"
        aria-label="Notifications"
      >
        <Bell className="w-4 h-4" />
        {totalNotifCount > 0 && (
          <span className="px-1 min-w-[16px] h-4 rounded-full bg-orange-500 text-white text-[10px] font-bold flex items-center justify-center absolute -top-0.5 -right-0.5 shadow-xs tabular-nums">
            {totalNotifCount}
          </span>
        )}
      </button>

      {notifOpen && (
        <div className="fixed left-3 right-3 top-[56px] sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 w-auto sm:w-96 max-w-none sm:max-w-[92vw] bg-surface rounded-2xl shadow-2xl border border-line overflow-hidden z-50 animate-fade-in">
          <div className="px-4 py-3 bg-canvas border-b border-line flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="w-1 h-3.5 rounded-full bg-orange-500" />
              <span className="text-xs font-bold text-ink">Notifications</span>
              {totalNotifCount > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-orange-50 dark:bg-orange-950/40 border border-orange-200/80 text-orange-600 dark:text-orange-400 text-[10px] font-bold tabular-nums">
                  {totalNotifCount} action required
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {pushAvailable && (
                <button
                  type="button"
                  disabled={pushBusy}
                  onClick={() => void handleTogglePush()}
                  className={`px-2 py-0.5 rounded-lg border text-[10px] font-bold inline-flex items-center gap-1 transition-colors disabled:opacity-50 ${
                    pushSubscribed
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-950/40 dark:border-emerald-700 dark:text-emerald-300'
                      : 'bg-surface border-line text-ink-subtle hover:text-orange-600 hover:border-orange-300'
                  }`}
                  title={pushSubscribed ? 'Turn off phone/browser push alerts' : 'Enable phone/browser push alerts'}
                >
                  <BellRing className="w-3 h-3" />
                  <span>{pushSubscribed ? 'Push On' : 'Enable Push'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  onViewAllInQueue();
                  setNotifOpen(false);
                }}
                className="text-[11px] font-bold text-orange-600 hover:text-orange-700 press-fx"
              >
                View Queue &rarr;
              </button>
            </div>
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-line-subtle">
            {totalNotifCount === 0 ? (
              <div className="p-8 text-center">
                <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 flex items-center justify-center mx-auto mb-2.5">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <p className="text-xs font-bold text-ink">All caught up!</p>
                <p className="text-[11px] text-ink-subtle mt-0.5">
                  No pending employee verifications or urgent alerts.
                </p>
              </div>
            ) : (
              <>
                {/* Section: Paused Job Reminders (30m / 1h) */}
                {pausedReminders.length > 0 && (
                  <div className="p-2.5 space-y-1.5">
                    <div className="px-2 py-0.5 text-[10px] font-bold tracking-wider text-amber-700 dark:text-amber-400 uppercase flex items-center gap-1.5">
                      <PauseCircle className="w-3 h-3" />
                      <span>Paused Jobs ({pausedReminders.length})</span>
                    </div>
                    {pausedReminders.map(({ ticket: t, mins }) => (
                      <button
                        type="button"
                        key={`pause-${t.id}`}
                        onClick={() => {
                          onSelectTicket(t.id);
                          setNotifOpen(false);
                        }}
                        className="w-full text-left p-2.5 rounded-xl bg-amber-50/60 hover:bg-amber-100/70 dark:bg-amber-950/30 dark:hover:bg-amber-950/50 border border-amber-200 dark:border-amber-800/70 transition-all duration-150 flex items-start justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-surface border border-amber-300 text-amber-800 shrink-0 whitespace-nowrap">
                              {t.ticketCode}
                            </span>
                            <span className="font-bold text-ink truncate">{t.task}</span>
                          </div>
                          <p className="text-[11px] text-amber-800 dark:text-amber-300 mt-1">
                            Paused for {mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins}m`} • Resume or resolve
                          </p>
                        </div>
                        <ChevronRight className="w-4 h-4 text-amber-600 shrink-0 self-center" />
                      </button>
                    ))}
                  </div>
                )}

                {/* Section: Pending Closure Verifications */}
                {pendingVerifications.length > 0 && (
                  <div className="p-2.5 space-y-1.5">
                    <div className="px-2 py-0.5 text-[10px] font-bold tracking-wider text-amber-700 dark:text-amber-400 uppercase flex items-center gap-1.5">
                      <Clock className="w-3 h-3" />
                      <span>Awaiting Employee Sign-Off ({pendingVerifications.length})</span>
                    </div>
                    {pendingVerifications.map((t) => (
                      <div
                        key={t.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => {
                          onSelectTicket(t.id);
                          setNotifOpen(false);
                        }}
                        onKeyDown={(e) => {
                          if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) {
                            e.preventDefault();
                            onSelectTicket(t.id);
                            setNotifOpen(false);
                          }
                        }}
                        className="p-2.5 rounded-xl bg-canvas/50 hover:bg-orange-50/50 dark:hover:bg-zinc-800/60 border border-line hover:border-orange-200 transition-all duration-150 cursor-pointer flex items-start justify-between gap-2 text-xs group focus:outline-none focus:ring-2 focus:ring-orange-400"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-surface border border-line text-ink group-hover:bg-orange-500 group-hover:text-white group-hover:border-orange-500 transition-colors shrink-0 whitespace-nowrap">
                              {t.ticketCode}
                            </span>
                            <span className="font-bold text-ink truncate">{t.task}</span>
                          </div>
                          <p className="text-[11px] text-ink-subtle mt-1 truncate">
                            Repaired by {t.workedBy ?? 'IT'} • Awaiting {t.requestor} ({t.location})
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => handleCopy(e, t.ticketCode)}
                            className="px-2 py-1 rounded-lg bg-surface hover:bg-amber-50 text-amber-700 border border-amber-200 text-[11px] font-bold transition-colors press-fx flex items-center gap-1"
                            title="Copy employee verification share link"
                          >
                            {copiedCode === t.ticketCode ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-600" />
                                <span>Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3 text-amber-600" />
                                <span>Link</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Section: Critical & High Priority Alerts */}
                {priorityAlerts.length > 0 && (
                  <div className="p-2.5 space-y-1.5">
                    <div className="px-2 py-0.5 text-[10px] font-bold tracking-wider text-rose-700 dark:text-rose-400 uppercase flex items-center gap-1.5">
                      <Flame className="w-3 h-3" />
                      <span>Urgent Tickets ({priorityAlerts.length})</span>
                    </div>
                    {priorityAlerts.map((t) => (
                      <button
                        type="button"
                        key={t.id}
                        onClick={() => {
                          onSelectTicket(t.id);
                          setNotifOpen(false);
                        }}
                        className="w-full text-left p-2.5 rounded-xl bg-canvas/50 hover:bg-rose-50/50 dark:hover:bg-zinc-800/60 border border-line hover:border-rose-200 transition-all duration-150 cursor-pointer flex items-start justify-between gap-2 text-xs group focus:outline-none focus:ring-2 focus:ring-rose-400"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-surface border border-line text-ink group-hover:bg-rose-600 group-hover:text-white group-hover:border-rose-600 transition-colors shrink-0 whitespace-nowrap">
                              {t.ticketCode}
                            </span>
                            <span className="font-bold text-ink truncate">{t.task}</span>
                            <span
                              className={`text-[9px] font-bold px-1.5 py-0.2 rounded-md border ${getPriorityBadge(
                                t.priority
                              )}`}
                            >
                              {t.priority}
                            </span>
                          </div>
                          <p className="text-[11px] text-ink-subtle mt-1 truncate">
                            {t.requestor} • {t.location} • Status: {t.status}
                          </p>
                        </div>
                        <ChevronRight className="w-4 h-4 text-ink-faint group-hover:text-rose-600 shrink-0 self-center transition-colors" />
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
