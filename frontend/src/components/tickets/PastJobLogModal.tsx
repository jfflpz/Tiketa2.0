import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { History, Loader2, X, AlertCircle, Clock } from 'lucide-react';
import {
  directoryApi,
  extractApiErrorMessage,
  ticketsApi,
  type EmployeeLookupResult,
  type RequesterItem,
} from '../../api/client';
import { TASK_CATEGORIES } from '../../constants/domain';
import { useAppStore } from '../../store/useAppStore';
import { formatDurationCompact } from '../../utils/timeFormat';
import type { SupportMode } from '../../types/ticket';

export interface PastJobLogModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreated: () => void;
}

const fieldClass =
  'w-full px-3 py-2 bg-canvas border border-line rounded-xl text-xs text-ink focus:outline-none focus:border-orange-500 disabled:opacity-60';

const getTodayIso = (): string => {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Manila',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
};

const normalizeTimeWithSeconds = (value: string): string => {
  const clean = value.trim();
  if (/^\d{2}:\d{2}:\d{2}$/.test(clean)) return clean;
  if (/^\d{2}:\d{2}$/.test(clean)) return `${clean}:00`;
  return clean;
};

export const computePastDurationHours = (
  dateStarted: string,
  timeStarted: string,
  dateFinished: string,
  timeFinished: string
): number | null => {
  if (!dateStarted || !timeStarted || !dateFinished || !timeFinished) return null;
  const start = new Date(`${dateStarted}T${normalizeTimeWithSeconds(timeStarted)}`);
  const finish = new Date(`${dateFinished}T${normalizeTimeWithSeconds(timeFinished)}`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(finish.getTime())) return null;
  return (finish.getTime() - start.getTime()) / 3_600_000;
};

/**
 * Temporary modal for logging resolved IT work completed outside Tiketa.
 * Isolated cleanly so it can be removed when backlog entry is retired.
 */
export const PastJobLogModal: React.FC<PastJobLogModalProps> = ({
  isOpen,
  onClose,
  onCreated,
}) => {
  const currentUser = useAppStore((state) => state.currentUser);
  const dictionaries = useAppStore((state) => state.serverDictionaries);
  const fetchDictionaries = useAppStore((state) => state.fetchDictionaries);
  const itTeamMembers = useAppStore((state) => state.itTeamMembers);
  const fetchITMembers = useAppStore((state) => state.fetchITMembers);
  const addToast = useAppStore((state) => state.addToast);
  const invalidateHubSummaries = useAppStore((state) => state.invalidateHubSummaries);

  const isSupervisorOrAdmin = currentUser?.role === 'supervisor' || currentUser?.role === 'admin';

  const [requesterType, setRequesterType] = useState<'employee' | 'nonemployee'>('employee');
  const [employeeId, setEmployeeId] = useState('');
  const [employee, setEmployee] = useState<EmployeeLookupResult | null>(null);
  const [lookupStatus, setLookupStatus] = useState('Enter Employee ID (e.g. 1042)');
  const [isLookingUp, setIsLookingUp] = useState(false);

  const [nonEmployees, setNonEmployees] = useState<RequesterItem[]>([]);
  const [selectedNonEmpId, setSelectedNonEmpId] = useState('');
  const [locationId, setLocationId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [siteLocation, setSiteLocation] = useState('');

  const [taskCode, setTaskCode] = useState('PRN-TS');
  const [mode, setMode] = useState<SupportMode>('SITE');
  const [assignedTechId, setAssignedTechId] = useState('');
  const [dateStarted, setDateStarted] = useState(getTodayIso);
  const [timeStarted, setTimeStarted] = useState('09:00:00');
  const [dateFinished, setDateFinished] = useState(getTodayIso);
  const [timeFinished, setTimeFinished] = useState('09:30:00');
  const [description, setDescription] = useState('');
  const [resolutionNotes, setResolutionNotes] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (!dictionaries) void fetchDictionaries();
    if (isSupervisorOrAdmin && itTeamMembers.length === 0) void fetchITMembers();
    const today = getTodayIso();
    setRequesterType('employee');
    setEmployeeId('');
    setEmployee(null);
    setLookupStatus('Enter Employee ID (e.g. 1042)');
    setSelectedNonEmpId('');
    setLocationId('');
    setDepartmentId('');
    setSiteLocation('');
    setTaskCode(dictionaries?.tasks?.[0]?.code || 'PRN-TS');
    setMode('SITE');
    setAssignedTechId(currentUser?.id || '');
    setDateStarted(today);
    setTimeStarted('09:00:00');
    setDateFinished(today);
    setTimeFinished('09:30:00');
    setDescription('');
    setResolutionNotes('');
    setError(null);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || requesterType !== 'nonemployee') return;
    let cancelled = false;
    directoryApi
      .listRequesters({ requester_type: 'nonemployee', limit: 50 })
      .then((rows) => {
        if (!cancelled) setNonEmployees(rows);
      })
      .catch(() => {
        if (!cancelled) setNonEmployees([]);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, requesterType]);

  useEffect(() => {
    if (!isOpen || requesterType !== 'employee') return;
    const clean = employeeId.trim();
    setEmployee(null);
    if (!clean) {
      setLookupStatus('Enter Employee ID (e.g. 1042)');
      return;
    }
    if (!/^[0-9]{1,50}$/.test(clean)) {
      setLookupStatus('Use 1–50 numeric digits only.');
      return;
    }
    let cancelled = false;
    setIsLookingUp(true);
    setLookupStatus('Looking up employee...');
    const timer = window.setTimeout(async () => {
      try {
        const res = await directoryApi.lookupEmployee(clean);
        if (cancelled) return;
        if (!res.is_active) {
          setLookupStatus('Employee profile is inactive.');
          return;
        }
        setEmployee(res);
        setLookupStatus(`${res.full_name} • ${res.location_name} • ${res.department_name}`);
      } catch (err: unknown) {
        if (cancelled) return;
        setLookupStatus(extractApiErrorMessage(err, 'Employee not found in directory.'));
      } finally {
        if (!cancelled) setIsLookingUp(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isOpen, requesterType, employeeId]);

  if (!isOpen || typeof document === 'undefined') return null;

  const taskOptions =
    dictionaries?.tasks && dictionaries.tasks.length > 0
      ? dictionaries.tasks
      : TASK_CATEGORIES.map((t) => ({ id: t.code, code: t.code, name: t.name }));

  const durationHours = computePastDurationHours(
    dateStarted,
    timeStarted,
    dateFinished,
    timeFinished
  );
  const isDurationValid = durationHours !== null && durationHours > 0;

  const handleSelectNonEmp = (reqId: string) => {
    setSelectedNonEmpId(reqId);
    const found = nonEmployees.find((r) => r.id === reqId);
    if (found) {
      setLocationId(found.location_id);
      setDepartmentId(found.department_id);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (requesterType === 'employee' && !employee) {
      setError('Enter and match an active Employee ID first.');
      return;
    }
    if (requesterType === 'nonemployee' && !selectedNonEmpId) {
      setError('Select a Non-Employee / Visitor requester.');
      return;
    }
    if (!isDurationValid) {
      setError('Finished date and time must be later than started date and time.');
      return;
    }

    setIsSubmitting(true);
    try {
      const created = await ticketsApi.createPastJobLog({
        employee_id: requesterType === 'employee' ? employee!.employee_id : undefined,
        requester_id: requesterType === 'nonemployee' ? selectedNonEmpId : undefined,
        location_id: requesterType === 'nonemployee' && locationId ? locationId : undefined,
        department_id: requesterType === 'nonemployee' && departmentId ? departmentId : undefined,
        site_location: siteLocation.trim() || null,
        task_code: taskCode,
        mode,
        assigned_tech_id: isSupervisorOrAdmin && assignedTechId ? assignedTechId : undefined,
        date_started: dateStarted,
        time_started: normalizeTimeWithSeconds(timeStarted),
        date_finished: dateFinished,
        time_finished: normalizeTimeWithSeconds(timeFinished),
        description: description.trim(),
        resolution_notes: resolutionNotes.trim() || null,
      });

      addToast(
        `Past Job Logged (${created.ticket_code})`,
        'Saved to Job Logs as Closed (CLSD) with no notification emails sent.',
        'success'
      );
      invalidateHubSummaries();
      onCreated();
      onClose();
    } catch (err: unknown) {
      setError(extractApiErrorMessage(err, 'Failed to record past IT job log.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="past-job-modal-title"
    >
      <div
        className="fixed inset-0"
        onClick={() => !isSubmitting && onClose()}
        aria-hidden="true"
      />

      <section className="relative z-10 w-full max-w-lg bg-surface border border-line rounded-3xl shadow-2xl flex flex-col max-h-[88vh] overflow-hidden">
        <header className="px-6 py-4 bg-canvas border-b border-line flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center">
              <History className="w-4 h-4" />
            </div>
            <div>
              <h2 id="past-job-modal-title" className="text-sm font-bold text-ink">
                Log Past IT Job (Temporary Backlog Tool)
              </h2>
              <p className="text-[11px] text-ink-subtle">
                Records previously completed work directly as Closed (CLSD)
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label="Close past job modal"
            className="p-1.5 rounded-xl border border-line text-ink-subtle hover:text-ink press-fx"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        <form onSubmit={handleSubmit} className="flex-1 flex flex-col min-h-0 overflow-hidden">
          <div className="flex-1 overflow-y-auto p-6 space-y-4">
            <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-800">
              Temporary backlog entry: records resolved work completed outside Tiketa without triggering employee confirmation emails.
            </div>

            {error && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-center gap-2 text-xs text-rose-700">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-500" />
                <span>{error}</span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-1.5 bg-canvas p-1 rounded-xl border border-line">
              <button
                type="button"
                onClick={() => setRequesterType('employee')}
                className={`py-1.5 px-3 rounded-lg text-xs font-semibold transition-colors ${
                  requesterType === 'employee'
                    ? 'bg-zinc-900 text-white shadow-sm'
                    : 'text-ink-subtle hover:text-ink'
                }`}
              >
                Registered Employee
              </button>
              <button
                type="button"
                onClick={() => setRequesterType('nonemployee')}
                className={`py-1.5 px-3 rounded-lg text-xs font-semibold transition-colors ${
                  requesterType === 'nonemployee'
                    ? 'bg-zinc-900 text-white shadow-sm'
                    : 'text-ink-subtle hover:text-ink'
                }`}
              >
                Non-Employee / Visitor
              </button>
            </div>

            {requesterType === 'employee' ? (
              <div>
                <label className="block text-xs font-semibold text-ink">
                  Employee ID
                  <input
                    type="text"
                    value={employeeId}
                    onChange={(e) => setEmployeeId(e.target.value)}
                    placeholder="e.g. 1042"
                    className={fieldClass + ' mt-1'}
                  />
                </label>
                <p className={`text-[11px] mt-1 ${employee ? 'text-emerald-700 font-medium' : 'text-ink-subtle'}`}>
                  {isLookingUp ? 'Looking up employee...' : lookupStatus}
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                <label className="block text-xs font-semibold text-ink">
                  Non-Employee Requester
                  <select
                    aria-label="Past Job Non-Employee Requester"
                    value={selectedNonEmpId}
                    onChange={(e) => handleSelectNonEmp(e.target.value)}
                    className={fieldClass + ' mt-1'}
                  >
                    <option value="">Select non-employee...</option>
                    {nonEmployees.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.full_name}{r.external_ref ? ` (${r.external_ref})` : ''}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="grid grid-cols-2 gap-2">
                  <label className="text-[11px] font-semibold text-ink">
                    Terminal Hub
                    <select
                      aria-label="Past Job Terminal Hub"
                      value={locationId}
                      onChange={(e) => setLocationId(e.target.value)}
                      className={fieldClass + ' mt-1'}
                    >
                      <option value="">Default from profile</option>
                      {(dictionaries?.locations ?? []).map((loc) => (
                        <option key={loc.id} value={loc.id}>
                          {loc.name} ({loc.code})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-[11px] font-semibold text-ink">
                    Department
                    <select
                      aria-label="Past Job Department"
                      value={departmentId}
                      onChange={(e) => setDepartmentId(e.target.value)}
                      className={fieldClass + ' mt-1'}
                    >
                      <option value="">Default from profile</option>
                      {(dictionaries?.departments ?? []).map((dept) => (
                        <option key={dept.id} value={dept.id}>
                          {dept.name} ({dept.code})
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>
            )}

            <label className="block text-xs font-semibold text-ink">
              Specific Site / Booth / Area (optional)
              <input
                type="text"
                maxLength={150}
                value={siteLocation}
                onChange={(e) => setSiteLocation(e.target.value)}
                placeholder="e.g. Dispatch Window 2, Booth 4"
                className={fieldClass + ' mt-1'}
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs font-semibold text-ink">
                Issue Category
                <select
                  aria-label="Past Job Issue Category"
                  value={taskCode}
                  onChange={(e) => setTaskCode(e.target.value)}
                  className={fieldClass + ' mt-1'}
                >
                  {taskOptions.map((t) => (
                    <option key={t.code} value={t.code}>
                      {t.name} ({t.code})
                    </option>
                  ))}
                </select>
              </label>

              <label className="text-xs font-semibold text-ink">
                Support Mode
                <select
                  aria-label="Past Job Support Mode"
                  value={mode}
                  onChange={(e) => setMode(e.target.value as SupportMode)}
                  className={fieldClass + ' mt-1'}
                >
                  <option value="SITE">On-Site (SITE)</option>
                  <option value="REM">Remote (REM)</option>
                </select>
              </label>
            </div>

            {isSupervisorOrAdmin && (
              <label className="block text-xs font-semibold text-ink">
                Worked By (Technician)
                <select
                  aria-label="Past Job Worked By"
                  value={assignedTechId}
                  onChange={(e) => setAssignedTechId(e.target.value)}
                  className={fieldClass + ' mt-1'}
                >
                  {currentUser?.id && (
                    <option value={currentUser.id}>{currentUser.name} (Self)</option>
                  )}
                  {itTeamMembers
                    .filter((m) => m.id !== currentUser?.id && m.is_active !== false)
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({(m.systemRole || m.role || 'IT').toUpperCase()})
                      </option>
                    ))}
                </select>
              </label>
            )}

            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs font-semibold text-ink">
                Date Started
                <input
                  type="date"
                  required
                  aria-label="Past Job Date Started"
                  value={dateStarted}
                  onChange={(e) => setDateStarted(e.target.value)}
                  className={fieldClass + ' mt-1'}
                />
              </label>
              <label className="text-xs font-semibold text-ink">
                Time Started
                <input
                  type="time"
                  step="1"
                  required
                  aria-label="Past Job Time Started"
                  value={timeStarted}
                  onChange={(e) => setTimeStarted(e.target.value)}
                  className={fieldClass + ' mt-1'}
                />
              </label>
              <label className="text-xs font-semibold text-ink">
                Date Finished
                <input
                  type="date"
                  required
                  aria-label="Past Job Date Finished"
                  value={dateFinished}
                  onChange={(e) => setDateFinished(e.target.value)}
                  className={fieldClass + ' mt-1'}
                />
              </label>
              <label className="text-xs font-semibold text-ink">
                Time Finished
                <input
                  type="time"
                  step="1"
                  required
                  aria-label="Past Job Time Finished"
                  value={timeFinished}
                  onChange={(e) => setTimeFinished(e.target.value)}
                  className={fieldClass + ' mt-1'}
                />
              </label>
            </div>

            <div className="px-3 py-2 rounded-xl bg-canvas border border-line flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 text-ink-subtle font-medium">
                <Clock className="w-3.5 h-3.5 text-orange-500" />
                Computed Duration
              </span>
              <span
                data-testid="past-job-duration-preview"
                className={`font-mono font-bold ${isDurationValid ? 'text-emerald-700' : 'text-rose-600'}`}
              >
                {isDurationValid
                  ? formatDurationCompact(durationHours)
                  : 'Finish must be after start'}
              </span>
            </div>

            <label className="block text-xs font-semibold text-ink">
              Work / Technical Details (optional)
              <textarea
                rows={2}
                maxLength={20000}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe the reported problem..."
                className={fieldClass + ' mt-1'}
              />
            </label>

            <label className="block text-xs font-semibold text-ink">
              Resolution Notes (optional)
              <textarea
                rows={2}
                maxLength={5000}
                value={resolutionNotes}
                onChange={(e) => setResolutionNotes(e.target.value)}
                placeholder="Summary of the fix performed..."
                className={fieldClass + ' mt-1'}
              />
            </label>
          </div>

          <footer className="px-6 py-4 border-t border-line bg-canvas flex justify-end gap-2 shrink-0">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-line text-xs font-semibold text-ink hover:bg-surface disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !isDurationValid}
              className="px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{isSubmitting ? 'Saving...' : 'Save Past Job Log'}</span>
            </button>
          </footer>
        </form>
      </section>
    </div>,
    document.body
  );
};
