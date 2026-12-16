/**
 * Formats time values into standard 12-hour "hh:mm AM/PM" format.
 * Examples:
 *   "09:03:58.783562" -> "09:03 AM"
 *   "14:20:00"        -> "02:20 PM"
 *   "2026-11-11T09:03:58Z" -> "09:03 AM"
 */
export function formatStandardTime(timeStr?: unknown): string {
  if (timeStr == null) return '—';
  if (typeof timeStr !== 'string') return '—';
  const clean = timeStr.trim();
  if (!clean || clean === '—') return '—';

  // Already formatted as "hh:mm AM" or "hh:mm PM" (handles standard and non-breaking spaces)
  if (/^\d{1,2}:\d{2}\s+(?:AM|PM)$/i.test(clean)) {
    return clean;
  }

  // If time string starts with date-time (ISO 8601 or YYYY-MM-DD...)
  if (clean.includes('T') || (clean.includes('-') && clean.includes(':'))) {
    const d = new Date(clean);
    if (!isNaN(d.getTime())) {
      let hour = d.getHours();
      const minute = d.getMinutes().toString().padStart(2, '0');
      const ampm = hour >= 12 ? 'PM' : 'AM';
      hour = hour % 12;
      if (hour === 0) hour = 12;
      const hourStr = hour.toString().padStart(2, '0');
      return `${hourStr}:${minute} ${ampm}`;
    }
  }

  // If time string is "HH:MM:SS..." (e.g. "09:03:58.783562" or "14:04")
  const match = clean.match(/^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?/);
  if (match) {
    let hour = parseInt(match[1], 10);
    const minute = match[2];
    const ampm = hour >= 12 ? 'PM' : 'AM';
    hour = hour % 12;
    if (hour === 0) hour = 12;
    const hourStr = hour.toString().padStart(2, '0');
    return `${hourStr}:${minute} ${ampm}`;
  }

  return clean;
}

const MANILA_TZ = 'Asia/Manila';

export function getManilaDateKey(createdAt?: string | null, dateStarted?: string | null): string {
  if (createdAt) {
    const dt = new Date(createdAt);
    if (!Number.isNaN(dt.getTime())) {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: MANILA_TZ,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(dt);
    }
  }
  if (dateStarted && /^\d{4}-\d{2}-\d{2}/.test(dateStarted.trim())) {
    return dateStarted.trim().slice(0, 10);
  }
  return 'unknown';
}

export function formatManilaShortDate(dateKey: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return 'Earlier';
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat('en-US', {
    timeZone: MANILA_TZ,
    month: 'short',
    day: '2-digit',
    year: 'numeric',
  }).format(dt);
}

export function getManilaDateHeadingMeta(dateKey: string): {
  label: string;
  tag: 'Today' | 'Yesterday' | null;
} {
  if (dateKey === 'unknown' || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    return { label: 'Older Tickets', tag: null };
  }
  const nowMs = Date.now();
  const fmtKey = (ms: number) =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone: MANILA_TZ,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(ms));

  const todayKey = fmtKey(nowMs);
  const yesterdayKey = fmtKey(nowMs - 86_400_000);
  const tag = dateKey === todayKey ? 'Today' : dateKey === yesterdayKey ? 'Yesterday' : null;
  return {
    label: `Tickets created on ${formatManilaShortDate(dateKey)}`,
    tag,
  };
}

export function formatManilaCreatedTime(
  createdAt?: string | null,
  timeStarted?: string | null
): string {
  if (createdAt) {
    const dt = new Date(createdAt);
    if (!Number.isNaN(dt.getTime())) {
      return new Intl.DateTimeFormat('en-US', {
        timeZone: MANILA_TZ,
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      }).format(dt);
    }
  }
  return formatStandardTime(timeStarted);
}

export function formatManilaReceiptDateTime(
  createdAt?: string | null,
  dateStarted?: string | null,
  timeStarted?: string | null
): string {
  const dateKey = getManilaDateKey(createdAt, dateStarted);
  const datePart = dateKey !== 'unknown' ? formatManilaShortDate(dateKey) : '—';
  const timePart = formatManilaCreatedTime(createdAt, timeStarted);
  if (datePart === '—' && timePart === '—') return '—';
  if (datePart === '—') return timePart;
  if (timePart === '—') return datePart;
  return `${datePart} • ${timePart}`;
}

export function formatDurationHMS(hours?: number | null): string {
  if (hours == null || Number.isNaN(hours)) return '—';
  const sign = hours < 0 ? '-' : '';
  const totalSec = Math.round(Math.abs(hours) * 3600);
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) {
    if (secs > 0) return `${sign}${hrs}h ${mins}m ${secs}s`;
    return mins > 0 ? `${sign}${hrs}h ${mins}m` : `${sign}${hrs}h`;
  }
  if (mins > 0) return secs > 0 ? `${sign}${mins}m ${secs}s` : `${sign}${mins}m`;
  return `${sign}${secs}s`;
}

export function formatMinutesHMS(minutes?: number | null): string {
  if (minutes == null || Number.isNaN(minutes)) return '—';
  return formatDurationHMS(minutes / 60);
}

export function formatDaysHMS(days?: number | null): string {
  if (days == null || Number.isNaN(days)) return '—';
  return formatDurationHMS(days * 24);
}

export function formatDurationCompact(hours?: number | null): string {
  return formatDurationHMS(hours);
}
