import React from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts';
import { AlertTriangle } from 'lucide-react';
import type { TransitLagRow } from '../../reports/types/reportSchemas';
import { formatDaysHMS } from '../../../utils/timeFormat';

export interface TurnaroundLagChartProps {
  data: TransitLagRow[];
}

const tooltipStyle = {
  backgroundColor: '#FFFFFF',
  borderColor: '#ECEEF2',
  borderRadius: '12px',
  fontSize: '12px',
};

const tickStyle = { fontSize: 11, fill: '#6B7280' };

export const TurnaroundLagChart: React.FC<TurnaroundLagChartProps> = ({ data }) => {
  // @spec F-05: Preserve negative transit lag with a visible data-review indicator; do not silently zero negative/null values
  const hasNegativeLag = data.some(
    (row) =>
      (row.meanTransitLagDays != null && row.meanTransitLagDays < 0) ||
      (row as any).dataReviewRequired === true
  );

  return (
    <div className="bg-surface border border-line rounded-3xl p-5 shadow-card flex flex-col justify-between">
      <div>
        <div className="flex items-center justify-between mb-1">
          <h2 className="text-sm font-bold text-ink">
            Travel &amp; Wait Time vs. Repair Time
          </h2>
        </div>
        <p className="text-xs text-ink-subtle mb-3">
          Compares travel and waiting time against active hands-on repair time.
        </p>

        {hasNegativeLag && (
          <div
            role="alert"
            className="mb-3 px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-center gap-2"
          >
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              <strong>Check Timestamps:</strong> Some finished times are earlier than recorded travel/start times. Please review the ticket dates.
            </span>
          </div>
        )}
      </div>

      <div className="h-56 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data}>
            <CartesianGrid strokeDasharray="3 3" stroke="#ECEEF2" />
            <XAxis dataKey="location" tick={tickStyle} />
            <YAxis tick={tickStyle} domain={['auto', 'auto']} />
            <Tooltip
              contentStyle={tooltipStyle}
              formatter={(value) => formatDaysHMS(Number(value))}
            />
            <Bar
              dataKey="meanTurnaroundDays"
              name="Total Time to Close"
              fill="#18181B"
              radius={[6, 6, 0, 0]}
            />
            <Bar
              dataKey="meanTransitLagDays"
              name="Travel / Wait Time"
              fill="#13784F"
              radius={[6, 6, 0, 0]}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};
