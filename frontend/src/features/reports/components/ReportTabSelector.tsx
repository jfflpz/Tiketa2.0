import React from 'react';
import { REPORT_TABS } from '../types/reportSchemas';

export interface ReportTabSelectorProps {
  activeReportId: number;
  onSelectReportId: (id: number) => void;
  variant?: 'tabs' | 'pills';
}

export const ReportTabSelector: React.FC<ReportTabSelectorProps> = ({
  activeReportId,
  onSelectReportId,
  variant = 'tabs',
}) => {
  if (variant === 'pills') {
    return (
      <div className="flex flex-wrap gap-1.5 bg-canvas p-1.5 rounded-2xl border border-line">
        {REPORT_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => onSelectReportId(tab.id)}
            className={`px-3 py-1.5 rounded-xl text-xs transition-all duration-150 press-fx ${
              activeReportId === tab.id
                ? 'bg-orange-500 text-white font-semibold shadow-xs'
                : 'text-ink-subtle hover:text-ink font-medium'
            }`}
          >
            {tab.title}
          </button>
        ))}
      </div>
    );
  }

  return (
    <div className="bg-surface border border-line rounded-2xl p-2 shadow-card flex items-center gap-1.5 overflow-x-auto animate-card-in stagger-2">
      {REPORT_TABS.map((tab) => {
        const Icon = tab.icon;
        const isActive = tab.id === activeReportId;
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => onSelectReportId(tab.id)}
            className={`py-2 px-3 rounded-xl text-xs font-bold transition-all duration-150 press-fx flex items-center gap-2 whitespace-nowrap ${
              isActive
                ? 'bg-orange-500 text-white shadow-xs'
                : 'text-ink-subtle hover:text-ink hover:bg-canvas'
            }`}
          >
            <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-white' : 'text-ink-faint'}`} />
            <span>{tab.shortTitle}</span>
          </button>
        );
      })}
    </div>
  );
};
