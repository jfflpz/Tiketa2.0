import type { AvailabilityStatus } from '../types/team';

export interface AvailabilityMeta {
  value: AvailabilityStatus;
  label: string;
  badgeClass: string;
  dotClass: string;
  activeChipClass: string;
}

export const AVAILABILITY_OPTIONS: AvailabilityMeta[] = [
  {
    value: 'available',
    label: 'Available',
    badgeClass:
      'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
    dotClass: 'bg-emerald-500',
    activeChipClass: 'bg-emerald-600 text-white border-emerald-600 shadow-sm',
  },
  {
    value: 'busy',
    label: 'Busy',
    badgeClass:
      'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
    dotClass: 'bg-amber-500',
    activeChipClass: 'bg-amber-500 text-white border-amber-500 shadow-sm',
  },
  {
    value: 'on_leave',
    label: 'On Leave',
    badgeClass:
      'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30',
    dotClass: 'bg-sky-500',
    activeChipClass: 'bg-sky-600 text-white border-sky-600 shadow-sm',
  },
  {
    value: 'off_duty',
    label: 'Off Duty',
    badgeClass:
      'bg-zinc-100 text-zinc-600 border-zinc-200 dark:bg-zinc-500/15 dark:text-zinc-300 dark:border-zinc-500/30',
    dotClass: 'bg-zinc-400',
    activeChipClass: 'bg-zinc-700 text-white border-zinc-700 shadow-sm',
  },
];

export function getAvailabilityMeta(status?: AvailabilityStatus | null): AvailabilityMeta {
  return (
    AVAILABILITY_OPTIONS.find((opt) => opt.value === status) || AVAILABILITY_OPTIONS[0]
  );
}
