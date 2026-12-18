// @spec FR-QUEUE-03: Status Pill Matrix (Open, In Progress, Resolved, Closed)
import React from 'react';
import { TicketStatus } from '../../types/ticket';

interface StatusBadgeProps {
  status: TicketStatus;
  size?: 'sm' | 'md';
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({ status, size = 'md' }) => {
  const styles: Record<TicketStatus, { bg: string; text: string; dot: string; label: string }> = {
    OPEN: {
      bg: 'bg-zinc-100 border-zinc-200 dark:bg-zinc-500/15 dark:border-zinc-500/30',
      text: 'text-zinc-700 dark:text-zinc-300',
      dot: 'bg-zinc-500',
      label: 'Open',
    },
    PROG: {
      bg: 'bg-lav border-indigo-200/80 dark:bg-indigo-500/15 dark:border-indigo-500/30',
      text: 'text-lav-text dark:text-indigo-300',
      dot: 'bg-indigo-600 dark:bg-indigo-400 animate-pulse',
      label: 'In Progress',
    },
    RESL: {
      bg: 'bg-peach border-orange-200/80 dark:bg-orange-500/15 dark:border-orange-500/30',
      text: 'text-peach-text dark:text-orange-300',
      dot: 'bg-orange-500 dark:bg-orange-400 animate-pulse',
      label: 'Needs Verification',
    },
    CLSD: {
      bg: 'bg-mint border-emerald-200/80 dark:bg-emerald-500/15 dark:border-emerald-500/30',
      text: 'text-mint-text dark:text-emerald-300',
      dot: 'bg-emerald-600 dark:bg-emerald-400',
      label: 'Closed',
    },
  };

  const s = styles[status];
  const pad = size === 'sm' ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs';

  return (
    <span
      className={`inline-flex items-center gap-1.5 font-medium rounded-full border ${s.bg} ${s.text} ${pad}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${s.dot}`} />
      {s.label}
    </span>
  );
};
