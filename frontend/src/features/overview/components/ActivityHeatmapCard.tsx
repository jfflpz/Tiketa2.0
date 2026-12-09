import React, { useMemo, useState } from 'react';
import { Flame } from 'lucide-react';
import type { Ticket } from '../../../types/ticket';

export interface ActivityHeatmapCardProps {
  tickets: Ticket[];
}

interface DayCell {
  iso: string;
  label: string;
  count: number;
  inRange: boolean;
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function getIntensityClass(count: number): string {
  if (count <= 0) return 'bg-[#EAEFF5] dark:bg-zinc-800/80 border-transparent';
  if (count === 1) return 'bg-orange-200 dark:bg-orange-950 border-orange-300/60 dark:border-orange-900';
  if (count <= 3) return 'bg-orange-400 dark:bg-orange-700 border-orange-500/40 dark:border-orange-600';
  if (count <= 5) return 'bg-orange-500 dark:bg-orange-500 border-orange-600/40';
  return 'bg-orange-700 dark:bg-orange-400 border-orange-800/40';
}

export const ActivityHeatmapCard: React.FC<ActivityHeatmapCardProps> = ({ tickets }) => {
  const [modeFilter, setModeFilter] = useState<'ALL' | 'REMOTE' | 'ONSITE'>('ALL');
  const [hoveredCell, setHoveredCell] = useState<DayCell | null>(null);

  const { weeks, monthLabels, totalContributions } = useMemo(() => {
    const countsByDate = new Map<string, number>();

    for (const t of tickets) {
      const m = (t.mode || '').toLowerCase();
      const isRemote = m.includes('rem') || m.includes('anydesk');
      const isOnsite = m.includes('site');
      if (modeFilter === 'REMOTE' && !isRemote) continue;
      if (modeFilter === 'ONSITE' && !isOnsite) continue;
      // Count ticket activity primarily on completion/confirmation/start/creation date
      const rawDate = t.dateFinished || t.userConfirmedAt || t.dateStarted || t.createdAt || (t as any).created_at;
      if (!rawDate) continue;
      const iso = rawDate.slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) continue;
      countsByDate.set(iso, (countsByDate.get(iso) || 0) + 1);
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // Build 52 weeks ending on the Saturday of the current week (GitHub style)
    const endDay = new Date(today);
    const dayOfWeek = endDay.getDay(); // 0=Sun..6=Sat
    endDay.setDate(endDay.getDate() + (6 - dayOfWeek));

    const startDay = new Date(endDay);
    startDay.setDate(startDay.getDate() - (52 * 7 - 1));

    const rangeStart = new Date(today);
    rangeStart.setDate(rangeStart.getDate() - 364);

    const builtWeeks: DayCell[][] = [];
    const builtMonthLabels: { colIndex: number; label: string }[] = [];
    let lastMonth = -1;
    let total = 0;

    const cursor = new Date(startDay);
    for (let w = 0; w < 52; w++) {
      const weekCol: DayCell[] = [];
      for (let d = 0; d < 7; d++) {
        const y = cursor.getFullYear();
        const m = String(cursor.getMonth() + 1).padStart(2, '0');
        const day = String(cursor.getDate()).padStart(2, '0');
        const iso = `${y}-${m}-${day}`;
        const inRange = cursor >= rangeStart && cursor <= today;
        const count = inRange ? (countsByDate.get(iso) || 0) : 0;
        if (inRange) total += count;

        if (d === 0 && cursor.getMonth() !== lastMonth && cursor <= today) {
          builtMonthLabels.push({ colIndex: w, label: MONTH_SHORT[cursor.getMonth()] });
          lastMonth = cursor.getMonth();
        }

        weekCol.push({
          iso,
          label: cursor.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
          count,
          inRange,
        });
        cursor.setDate(cursor.getDate() + 1);
      }
      builtWeeks.push(weekCol);
    }

    return { weeks: builtWeeks, monthLabels: builtMonthLabels, totalContributions: total };
  }, [tickets, modeFilter]);

  return (
    <div className="bg-white border border-line rounded-2xl p-5 shadow-card space-y-3.5 animate-card-in stagger-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-orange-500/10 text-orange-600 flex items-center justify-center shrink-0">
            <Flame className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-ink tabular-nums">
              {totalContributions} ticket activities in the last year
            </h3>
            <p className="text-[11px] text-ink-subtle">
              Daily repair &amp; resolution cadence across your assigned workbench
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex items-center p-0.5 rounded-xl bg-canvas border border-line text-[11px] font-semibold">
            {(['ALL', 'REMOTE', 'ONSITE'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setModeFilter(mode)}
                className={`px-2.5 py-1 rounded-lg transition-all duration-150 ${
                  modeFilter === mode
                    ? 'bg-orange-500 text-white shadow-2xs'
                    : 'text-ink-subtle hover:text-ink'
                }`}
              >
                {mode === 'ALL' ? 'All Modes' : mode === 'REMOTE' ? 'Remote' : 'On-Site Only'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Heatmap Matrix */}
      <div className="overflow-x-auto pb-1">
        <div className="min-w-[660px]">
          {/* Month Headers */}
          <div className="relative h-4 mb-1 ml-7 text-[10px] font-semibold text-ink-faint">
            {monthLabels.map((m, idx) => (
              <span
                key={`${m.label}-${idx}`}
                style={{ left: `${(m.colIndex / 52) * 100}%` }}
                className="absolute top-0"
              >
                {m.label}
              </span>
            ))}
          </div>

          <div className="flex items-start gap-1.5">
            {/* Weekday Labels */}
            <div className="grid grid-rows-7 gap-[3px] text-[10px] font-medium text-ink-faint pr-1 pt-[1px] shrink-0">
              <span className="h-[11px] leading-[11px]">&nbsp;</span>
              <span className="h-[11px] leading-[11px]">Mon</span>
              <span className="h-[11px] leading-[11px]">&nbsp;</span>
              <span className="h-[11px] leading-[11px]">Wed</span>
              <span className="h-[11px] leading-[11px]">&nbsp;</span>
              <span className="h-[11px] leading-[11px]">Fri</span>
              <span className="h-[11px] leading-[11px]">&nbsp;</span>
            </div>

            {/* 52-Week Grid */}
            <div className="grid grid-flow-col gap-[3px] flex-1">
              {weeks.map((week, wIdx) => (
                <div key={wIdx} className="grid grid-rows-7 gap-[3px]">
                  {week.map((day) => (
                    <div
                      key={day.iso}
                      onMouseEnter={() => setHoveredCell(day)}
                      onMouseLeave={() => setHoveredCell(null)}
                      title={`${day.count} ticket${day.count === 1 ? '' : 's'} on ${day.label}`}
                      className={`w-[11px] h-[11px] rounded-[2.5px] border transition-transform duration-150 hover:scale-125 cursor-pointer ${
                        day.inRange ? getIntensityClass(day.count) : 'opacity-25 bg-canvas border-transparent'
                      }`}
                    />
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Footer Info & Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-ink-subtle">
        <span className="min-h-[16px] font-medium">
          {hoveredCell
            ? `${hoveredCell.count} ticket${hoveredCell.count === 1 ? '' : 's'} recorded on ${hoveredCell.label}`
            : 'Hover any cell to inspect daily ticket resolution activity'}
        </span>
        <div className="flex items-center gap-1.5 text-[10px] font-semibold text-ink-faint">
          <span>Less</span>
          <span className="w-2.5 h-2.5 rounded-[2px] bg-[#EAEFF5] dark:bg-zinc-800" />
          <span className="w-2.5 h-2.5 rounded-[2px] bg-orange-200 dark:bg-orange-950" />
          <span className="w-2.5 h-2.5 rounded-[2px] bg-orange-400 dark:bg-orange-700" />
          <span className="w-2.5 h-2.5 rounded-[2px] bg-orange-500" />
          <span className="w-2.5 h-2.5 rounded-[2px] bg-orange-700 dark:bg-orange-400" />
          <span>More</span>
        </div>
      </div>
    </div>
  );
};
