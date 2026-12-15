import React from 'react';
import { AlertTriangle, Link2, Mail, UserCheck } from 'lucide-react';
import type { IncompleteSummaryOut } from '../../api/client';

export interface IncompleteCredentialsBannerProps {
  summary: IncompleteSummaryOut | null;
  canManageTeam: boolean;
  onCompleteEmails: () => void;
  onReviewUnlinked: () => void;
  onReviewNonEmployees: () => void;
}

/** Shared live warning strip for missing-email profiles, unlinked historical logs, and NE accounts. */
export const IncompleteCredentialsBanner: React.FC<IncompleteCredentialsBannerProps> = ({
  summary,
  canManageTeam,
  onCompleteEmails,
  onReviewUnlinked,
  onReviewNonEmployees,
}) => {
  const missingEmailsTotal =
    (summary?.missing_email_employees ?? 0) + (summary?.missing_email_requesters ?? 0);
  const unlinkedTicketsCount = summary?.unlinked_tickets ?? 0;
  const unpromotedNeCount = summary?.unpromoted_nonemployees ?? 0;

  if (missingEmailsTotal <= 0 && unlinkedTicketsCount <= 0 && unpromotedNeCount <= 0) {
    return null;
  }

  return (
    <div
      role="region"
      aria-label="Incomplete credentials warning"
      className="rounded-2xl border border-amber-200 bg-amber-50/90 dark:bg-amber-950/30 dark:border-amber-700/60 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 shadow-card animate-fade-in"
    >
      <div className="flex items-start gap-3">
        <div className="p-2 rounded-xl bg-amber-100 dark:bg-amber-900/60 text-amber-700 dark:text-amber-300 shrink-0">
          <AlertTriangle className="w-4 h-4" />
        </div>
        <div className="space-y-0.5 text-xs">
          <p className="font-bold text-amber-950 dark:text-amber-100">
            Directory &amp; Historical Data Attention Needed
          </p>
          <p className="text-amber-800 dark:text-amber-200/90 flex flex-wrap items-center gap-x-3 gap-y-1">
            {missingEmailsTotal > 0 && (
              <span><strong>{missingEmailsTotal}</strong> profiles missing email</span>
            )}
            {unlinkedTicketsCount > 0 && (
              <span><strong>{unlinkedTicketsCount}</strong> unlinked historical tickets</span>
            )}
            {unpromotedNeCount > 0 && (
              <span><strong>{unpromotedNeCount}</strong> unpromoted NE requesters</span>
            )}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        {missingEmailsTotal > 0 && (
          <button
            type="button"
            onClick={onCompleteEmails}
            className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-2xs transition-colors press-fx"
          >
            <Mail className="w-3.5 h-3.5" />
            <span>Complete Missing Emails</span>
          </button>
        )}
        {unlinkedTicketsCount > 0 && (
          <button
            type="button"
            onClick={onReviewUnlinked}
            className="px-3 py-1.5 rounded-xl bg-white dark:bg-surface hover:bg-amber-100 dark:hover:bg-amber-950/60 border border-amber-300 dark:border-amber-700/60 text-amber-900 dark:text-amber-200 text-xs font-bold inline-flex items-center gap-1.5 transition-colors press-fx"
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>Review Unlinked Logs</span>
          </button>
        )}
        {unpromotedNeCount > 0 && canManageTeam && (
          <button
            type="button"
            onClick={onReviewNonEmployees}
            className="px-3 py-1.5 rounded-xl bg-white dark:bg-surface hover:bg-amber-100 dark:hover:bg-amber-950/60 border border-amber-300 dark:border-amber-700/60 text-amber-900 dark:text-amber-200 text-xs font-bold inline-flex items-center gap-1.5 transition-colors press-fx"
          >
            <UserCheck className="w-3.5 h-3.5" />
            <span>Review NE Directory</span>
          </button>
        )}
      </div>
    </div>
  );
};
