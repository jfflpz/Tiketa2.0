import React, { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { directoryApi, type DuplicateMatchItem } from '../../api/client';

interface DuplicateNameWarningProps {
  fullName: string;
  locationId?: string;
  departmentId?: string;
}

export const DuplicateNameWarning: React.FC<DuplicateNameWarningProps> = ({
  fullName,
  locationId,
  departmentId,
}) => {
  const [matches, setMatches] = useState<DuplicateMatchItem[]>([]);

  useEffect(() => {
    const trimmed = fullName.trim();
    if (trimmed.length < 3) {
      setMatches([]);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const res = await directoryApi.duplicateCheck({
          full_name: trimmed,
          location_id: locationId || undefined,
          department_id: departmentId || undefined,
        });
        if (!cancelled) {
          setMatches(Array.isArray(res) ? res : []);
        }
      } catch {
        if (!cancelled) setMatches([]);
      }
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [fullName, locationId, departmentId]);

  if (matches.length === 0) return null;

  return (
    <div
      role="status"
      className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-[11px] text-amber-900 dark:text-amber-200 space-y-1.5"
    >
      <div className="flex items-center gap-1.5 font-bold">
        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
        <span>
          Possible existing {matches.length === 1 ? 'profile' : 'profiles'} found ({matches.length})
        </span>
      </div>
      <ul className="space-y-1 pl-5 list-disc">
        {matches.slice(0, 4).map((m) => (
          <li key={`${m.kind}:${m.record_id}`}>
            <span className="font-semibold">{m.full_name}</span>{' '}
            <span className="font-mono text-[10px] opacity-85">
              ({m.identifier || (m.kind === 'employee' ? 'Emp' : 'NE')}
              {m.is_id_pending ? ' • Pending HR ID' : ''})
            </span>{' '}
            — {m.location_name || '—'} / {m.department_name || '—'}{' '}
            <span className="opacity-75">[{m.match_reason}]</span>
          </li>
        ))}
      </ul>
      <p className="text-[10px] opacity-85">
        Check if this person is already listed above before creating a duplicate account.
      </p>
    </div>
  );
};
