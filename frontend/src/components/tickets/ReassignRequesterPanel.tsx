import React, { useEffect, useRef, useState } from 'react';
import { UserRoundCog, Loader2 } from 'lucide-react';
import {
  directoryApi,
  ticketsApi,
  extractApiErrorMessage,
  type EmployeeLookupResult,
  type RequesterItem,
} from '../../api/client';
import { mapStaffTicket } from '../../utils/mapStaffTicket';
import { formatPersonNameLastFirst } from '../../utils/nameFormat';
import { DuplicateNameWarning } from '../common/DuplicateNameWarning';
import { useAppStore } from '../../store/useAppStore';
import type { Ticket } from '../../types/ticket';

export interface ReassignRequesterPanelProps {
  ticket: Ticket;
  canReassign: boolean;
}

type SearchMatch =
  | { kind: 'employee'; data: EmployeeLookupResult }
  | { kind: 'nonemployee'; data: RequesterItem };

interface SelectedTarget {
  kind: 'employee' | 'requester';
  id: string;
  label: string;
  scope: string;
}

export const ReassignRequesterPanel: React.FC<ReassignRequesterPanelProps> = ({
  ticket,
  canReassign,
}) => {
  const fetchTicketDelegations = useAppStore((state) => state.fetchTicketDelegations);
  const fetchInspectedTicketApi = useAppStore((state) => state.fetchInspectedTicketApi);
  const serverDictionaries = useAppStore((state) => state.serverDictionaries);
  const addToast = useAppStore((state) => state.addToast);

  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [target, setTarget] = useState<SelectedTarget | null>(null);
  const [matches, setMatches] = useState<SearchMatch[]>([]);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookupNotFound, setLookupNotFound] = useState(false);
  const [isLookingUp, setIsLookingUp] = useState(false);

  const [showRegisterNonEmp, setShowRegisterNonEmp] = useState(false);
  const [newNonEmpName, setNewNonEmpName] = useState('');
  const [newNonEmpEmail, setNewNonEmpEmail] = useState('');
  const [newNonEmpRef, setNewNonEmpRef] = useState('');
  const [newNonEmpCompanyId, setNewNonEmpCompanyId] = useState('');
  const [newNonEmpLocationId, setNewNonEmpLocationId] = useState('');
  const [newNonEmpDeptId, setNewNonEmpDeptId] = useState('');
  const [isRegisteringNonEmp, setIsRegisteringNonEmp] = useState(false);
  const [registerError, setRegisterError] = useState<string | null>(null);

  const [replaceReporter, setReplaceReporter] = useState(false);
  const [grantConfirm, setGrantConfirm] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const seqRef = useRef(0);
  const selectedFromSearchRef = useRef<string | null>(null);

  const filterDepartmentsForLocation = (locationId: string) => {
    if (!serverDictionaries) return [];
    if (!locationId) return serverDictionaries.departments;
    const activeMappings = (serverDictionaries.location_departments || []).filter(
      (ld) => ld.location_id === locationId
    );
    if (activeMappings.length === 0) return serverDictionaries.departments;
    const allowedIds = new Set(activeMappings.map((m) => m.department_id));
    const filtered = serverDictionaries.departments.filter(
      (d) =>
        allowedIds.has(d.id) ||
        d.code.toUpperCase() === 'NA' ||
        d.name.trim().toUpperCase() === 'N/A'
    );
    return filtered.length > 0 ? filtered : serverDictionaries.departments;
  };

  const scopedDepartments = filterDepartmentsForLocation(newNonEmpLocationId);

  const resolveScopeLabel = (locId?: string | null, deptId?: string | null) => {
    const loc = serverDictionaries?.locations.find((l) => l.id === locId)?.name;
    const dept = serverDictionaries?.departments.find((d) => d.id === deptId)?.name;
    if (loc && dept) return `${loc} — ${dept}`;
    return loc || dept || 'Non-Employee';
  };

  // Keep department valid when selected location changes in registration form
  useEffect(() => {
    if (!showRegisterNonEmp || !serverDictionaries || !newNonEmpLocationId) return;
    const validDepts = filterDepartmentsForLocation(newNonEmpLocationId);
    if (validDepts.length > 0 && !validDepts.some((d) => d.id === newNonEmpDeptId)) {
      setNewNonEmpDeptId(validDepts[0].id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newNonEmpLocationId, showRegisterNonEmp, serverDictionaries]);

  useEffect(() => {
    const seq = ++seqRef.current;
    const raw = query.trim();

    if (selectedFromSearchRef.current && selectedFromSearchRef.current === raw) {
      selectedFromSearchRef.current = null;
      setIsLookingUp(false);
      setLookupNotFound(false);
      setMatches([]);
      return;
    }

    setTarget(null);
    setMatches([]);
    setLookupError(null);
    setLookupNotFound(false);

    if (!isOpen || showRegisterNonEmp || !raw) {
      setIsLookingUp(false);
      return;
    }

    const cleanDigits = raw.replace(/^FS-/i, '');
    const isNumericEmployee = /^[0-9]{1,50}$/.test(cleanDigits);
    const isNonEmpRef = /^NE-[0-9]{4,}$/i.test(raw);
    const isNameSearch = /[a-zA-Z]/.test(raw) && raw.length >= 2 && !isNonEmpRef;

    if (!isNumericEmployee && !isNonEmpRef && !isNameSearch) {
      setIsLookingUp(false);
      return;
    }

    let cancelled = false;
    setIsLookingUp(true);
    const timer = window.setTimeout(async () => {
      try {
        if (isNumericEmployee) {
          const emp = await directoryApi.lookupEmployee(cleanDigits);
          if (cancelled || seq !== seqRef.current) return;
          if (!emp.is_active) {
            setLookupNotFound(true);
            setLookupError('Employee account is inactive.');
          } else {
            setTarget({
              kind: 'employee',
              id: emp.id,
              label: `${emp.full_name} (FS-${emp.employee_id})`,
              scope: `${emp.location_name} — ${emp.department_name}`,
            });
          }
          return;
        }

        if (isNonEmpRef) {
          const rows = await directoryApi.listRequesters({
            requester_type: 'nonemployee',
            q: raw.toUpperCase(),
            limit: 10,
          });
          if (cancelled || seq !== seqRef.current) return;
          const exact = rows.find(
            (r) => r.is_active && (r.external_ref || '').toUpperCase() === raw.toUpperCase()
          );
          if (exact) {
            setTarget({
              kind: 'requester',
              id: exact.id,
              label: exact.external_ref
                ? `${exact.full_name} (${exact.external_ref})`
                : exact.full_name,
              scope: resolveScopeLabel(exact.location_id, exact.department_id),
            });
          } else {
            setLookupNotFound(true);
            setLookupError('No active non-employee matches this reference code.');
          }
          return;
        }

        const [empList, nonEmpList] = await Promise.all([
          directoryApi.getStaffEmployees({ q: raw, is_active: true, limit: 8 }),
          directoryApi.listRequesters({ requester_type: 'nonemployee', q: raw, limit: 8 }),
        ]);
        if (cancelled || seq !== seqRef.current) return;
        const combined: SearchMatch[] = [
          ...(Array.isArray(empList)
            ? empList.map((data): SearchMatch => ({ kind: 'employee', data }))
            : []),
          ...(Array.isArray(nonEmpList)
            ? nonEmpList
                .filter((r) => r.is_active)
                .map((data): SearchMatch => ({ kind: 'nonemployee', data }))
            : []),
        ];
        setMatches(combined);
        if (combined.length === 0) {
          setLookupNotFound(true);
          setLookupError('No matching employee or non-employee found.');
        }
      } catch (err) {
        if (cancelled || seq !== seqRef.current) return;
        setLookupNotFound(isNumericEmployee || isNonEmpRef);
        setLookupError(
          isNumericEmployee
            ? 'Employee ID not found or inactive.'
            : extractApiErrorMessage(err, 'Directory search failed. Please retry.')
        );
      } finally {
        if (!cancelled && seq === seqRef.current) setIsLookingUp(false);
      }
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, isOpen, showRegisterNonEmp]);

  if (!canReassign) return null;

  const hasExistingReporter = Boolean(
    ticket.reporterName && ticket.reporterName !== ticket.requestor
  );

  const openRegisterNonEmployee = () => {
    const trimmed = query.trim();
    const looksLikeName =
      trimmed.length > 0 &&
      /[a-zA-Z]/.test(trimmed) &&
      !/^NE-[0-9]{4,}$/i.test(trimmed) &&
      !/^FS-[0-9]+$/i.test(trimmed);

    setNewNonEmpName(looksLikeName ? formatPersonNameLastFirst(trimmed) : '');
    setNewNonEmpEmail('');
    setNewNonEmpRef(/^NE-[0-9]{4,}$/i.test(trimmed) ? trimmed.toUpperCase() : '');

    const defaultCompany =
      ticket.companyId || serverDictionaries?.companies[0]?.id || '';
    const defaultLocation =
      ticket.locationId || serverDictionaries?.locations[0]?.id || '';
    const validDepts = filterDepartmentsForLocation(defaultLocation);
    const defaultDept =
      (ticket.departmentId && validDepts.some((d) => d.id === ticket.departmentId)
        ? ticket.departmentId
        : validDepts[0]?.id) ||
      ticket.departmentId ||
      '';

    setNewNonEmpCompanyId(defaultCompany);
    setNewNonEmpLocationId(defaultLocation);
    setNewNonEmpDeptId(defaultDept);
    setRegisterError(null);
    setSubmitError(null);
    setMatches([]);
    setShowRegisterNonEmp(true);
  };

  const selectMatch = (match: SearchMatch) => {
    ++seqRef.current;
    setMatches([]);
    setLookupError(null);
    setLookupNotFound(false);
    setShowRegisterNonEmp(false);
    setSubmitError(null);
    if (match.kind === 'employee') {
      const emp = match.data;
      selectedFromSearchRef.current = emp.employee_id;
      setQuery(emp.employee_id);
      setTarget({
        kind: 'employee',
        id: emp.id,
        label: `${emp.full_name} (FS-${emp.employee_id})`,
        scope: `${emp.location_name} — ${emp.department_name}`,
      });
      return;
    }
    const req = match.data;
    const displayQuery = req.external_ref || req.full_name;
    selectedFromSearchRef.current = displayQuery;
    setQuery(displayQuery);
    setTarget({
      kind: 'requester',
      id: req.id,
      label: req.external_ref ? `${req.full_name} (${req.external_ref})` : req.full_name,
      scope: resolveScopeLabel(req.location_id, req.department_id),
    });
  };

  const handleRegisterNonEmployee = async () => {
    const cleanName = formatPersonNameLastFirst(newNonEmpName);
    if (!cleanName) {
      setRegisterError('Full name is required.');
      return;
    }
    if (!newNonEmpCompanyId || !newNonEmpLocationId || !newNonEmpDeptId) {
      setRegisterError('Company, station/location, and department are required.');
      return;
    }
    setRegisterError(null);
    setIsRegisteringNonEmp(true);
    try {
      const created = await directoryApi.registerNonEmployeeRequester({
        full_name: cleanName,
        email: newNonEmpEmail.trim() || null,
        external_ref: newNonEmpRef.trim() || null,
        company_id: newNonEmpCompanyId,
        location_id: newNonEmpLocationId,
        department_id: newNonEmpDeptId,
      });
      const displayRef = created.external_ref || created.full_name;
      selectedFromSearchRef.current = displayRef;
      setQuery(displayRef);
      setTarget({
        kind: 'requester',
        id: created.id,
        label: created.external_ref
          ? `${created.full_name} (${created.external_ref})`
          : created.full_name,
        scope: resolveScopeLabel(created.location_id, created.department_id),
      });
      setShowRegisterNonEmp(false);
      setLookupError(null);
      setLookupNotFound(false);
      addToast(
        'Non-Employee Profile Created',
        `${created.full_name} (${displayRef}) selected for reassignment.`,
        'success'
      );
    } catch (err) {
      setRegisterError(
        extractApiErrorMessage(err, 'Failed to create non-employee profile.')
      );
    } finally {
      setIsRegisteringNonEmp(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!target) {
      setSubmitError('Select a verified employee or non-employee first.');
      return;
    }
    setSubmitError(null);
    setIsSubmitting(true);
    try {
      const updated = mapStaffTicket(
        await ticketsApi.reassignRequester(ticket.id, {
          target_kind: target.kind,
          target_id: target.id,
          replace_reporter: hasExistingReporter ? replaceReporter : false,
          grant_reporter_confirm: grantConfirm,
        }),
        serverDictionaries
      );
      useAppStore.setState((state) => ({
        tickets: state.tickets.map((t) => (t.id === updated.id ? updated : t)),
        inspectedTicket:
          state.inspectedTicket?.id === updated.id ? updated : state.inspectedTicket,
      }));
      void fetchInspectedTicketApi?.(ticket.id);
      if (grantConfirm) {
        void fetchTicketDelegations(ticket.id);
      }
      addToast('Requester Reassigned', 'Affected requester and ticket scope updated.', 'success');
      setQuery('');
      setTarget(null);
      setMatches([]);
      setShowRegisterNonEmp(false);
      setReplaceReporter(false);
      setGrantConfirm(false);
      setIsOpen(false);
    } catch (err) {
      setSubmitError(extractApiErrorMessage(err, 'Failed to reassign requester.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const fieldClass =
    'w-full px-3 py-1.5 rounded-xl bg-surface border border-line text-xs text-ink focus:outline-none focus:border-zinc-500';

  return (
    <div
      data-testid="reassign-requester-panel"
      className="border border-line rounded-2xl bg-surface p-3.5 space-y-2.5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <UserRoundCog className="w-4 h-4 text-brand shrink-0" />
          <h4 className="text-xs font-bold text-ink uppercase tracking-wider">
            Affected Requester
          </h4>
        </div>
        <button
          type="button"
          onClick={() => {
            setIsOpen((prev) => !prev);
            setSubmitError(null);
            setShowRegisterNonEmp(false);
          }}
          className="px-2.5 py-1 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-[11px] font-semibold press-fx"
        >
          {isOpen ? 'Cancel' : 'Reassign Requester'}
        </button>
      </div>

      {isOpen && (
        <form
          onSubmit={handleSubmit}
          className="bg-canvas border border-line rounded-xl p-3 space-y-2.5"
        >
          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label
                htmlFor={`reassign-search-${ticket.id}`}
                className="block text-[11px] font-semibold text-ink"
              >
                New Affected Employee ID, Non-Employee Ref, or Name
              </label>
              <button
                type="button"
                onClick={() =>
                  showRegisterNonEmp
                    ? setShowRegisterNonEmp(false)
                    : openRegisterNonEmployee()
                }
                className="text-[11px] font-bold text-orange-600 hover:underline shrink-0"
              >
                {showRegisterNonEmp ? 'Cancel Registration' : '+ Create Non-Employee Profile'}
              </button>
            </div>
            <input
              id={`reassign-search-${ticket.id}`}
              type="text"
              value={query}
              onChange={(e) => {
                selectedFromSearchRef.current = null;
                setShowRegisterNonEmp(false);
                setQuery(e.target.value);
              }}
              placeholder="e.g. 2099, NE-0001, or search name…"
              disabled={isSubmitting || isRegisteringNonEmp}
              className={`${fieldClass} font-mono`}
            />
            <p className="mt-1 text-[10px] text-ink-subtle">
              Overwrites station, department, and contact email to match the new requester.
              {ticket.status === 'RESL' ? ' Rotates the active closure link.' : ''}
            </p>

            {isLookingUp && (
              <p className="mt-1 text-[11px] text-ink-subtle inline-flex items-center gap-1">
                <Loader2 className="w-3 h-3 animate-spin" /> Searching employees &amp; non-employees...
              </p>
            )}

            {!showRegisterNonEmp && !isLookingUp && matches.length > 0 && (
              <div
                data-testid="reassign-search-matches"
                className="mt-1.5 max-h-48 overflow-y-auto rounded-xl border border-line bg-surface divide-y divide-line"
              >
                {matches.map((match) => {
                  const key =
                    match.kind === 'employee'
                      ? `emp-${match.data.id}`
                      : `req-${match.data.id}`;
                  const title =
                    match.kind === 'employee'
                      ? `${match.data.full_name} (FS-${match.data.employee_id})`
                      : match.data.external_ref
                      ? `${match.data.full_name} (${match.data.external_ref})`
                      : match.data.full_name;
                  const subtitle =
                    match.kind === 'employee'
                      ? `${match.data.location_name} — ${match.data.department_name}`
                      : resolveScopeLabel(match.data.location_id, match.data.department_id);
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => selectMatch(match)}
                      className="w-full px-3 py-2 text-left hover:bg-canvas flex items-center justify-between gap-2 text-xs transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-ink truncate">{title}</div>
                        <div className="text-[10px] text-ink-subtle truncate">{subtitle}</div>
                      </div>
                      <span
                        className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          match.kind === 'employee'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                            : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
                        }`}
                      >
                        {match.kind === 'employee' ? 'Employee' : 'Non-Employee'}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {!showRegisterNonEmp && !isLookingUp && target && (
              <p
                data-testid="reassign-target-preview"
                className="mt-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300"
              >
                Selected: {target.label} ({target.scope})
              </p>
            )}

            {!showRegisterNonEmp && !isLookingUp && lookupError && (
              <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px]">
                <p className="text-rose-600 font-medium">{lookupError}</p>
                {lookupNotFound && (
                  <button
                    type="button"
                    onClick={openRegisterNonEmployee}
                    className="font-semibold text-orange-600 hover:underline"
                  >
                    Register as Non-Employee (Auto NE-ID)
                  </button>
                )}
              </div>
            )}
          </div>

          {showRegisterNonEmp && (
            <div
              data-testid="reassign-create-nonemp-form"
              className="space-y-2 p-3 rounded-xl bg-surface border border-line"
            >
              <span className="text-[11px] font-bold text-ink block">
                Create Non-Employee Profile
              </span>
              <input
                type="text"
                placeholder="Full name (e.g. Reyes, Alex)"
                value={newNonEmpName}
                onChange={(e) => setNewNonEmpName(e.target.value)}
                onBlur={() => setNewNonEmpName((prev) => formatPersonNameLastFirst(prev))}
                disabled={isRegisteringNonEmp}
                className={fieldClass}
              />
              <DuplicateNameWarning
                fullName={newNonEmpName}
                locationId={newNonEmpLocationId}
                departmentId={newNonEmpDeptId}
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="email"
                  placeholder="Email (optional)"
                  value={newNonEmpEmail}
                  onChange={(e) => setNewNonEmpEmail(e.target.value)}
                  disabled={isRegisteringNonEmp}
                  className={fieldClass}
                />
                <input
                  type="text"
                  placeholder="External Ref (blank = auto NE-XXXX)"
                  value={newNonEmpRef}
                  onChange={(e) => setNewNonEmpRef(e.target.value)}
                  disabled={isRegisteringNonEmp}
                  className={fieldClass}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select
                  aria-label="Non-employee company"
                  value={newNonEmpCompanyId}
                  onChange={(e) => setNewNonEmpCompanyId(e.target.value)}
                  disabled={isRegisteringNonEmp}
                  className={fieldClass}
                >
                  {(serverDictionaries?.companies ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Non-employee location"
                  value={newNonEmpLocationId}
                  onChange={(e) => setNewNonEmpLocationId(e.target.value)}
                  disabled={isRegisteringNonEmp}
                  className={fieldClass}
                >
                  {(serverDictionaries?.locations ?? []).map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Non-employee department"
                  value={newNonEmpDeptId}
                  onChange={(e) => setNewNonEmpDeptId(e.target.value)}
                  disabled={isRegisteringNonEmp}
                  className={fieldClass}
                >
                  {scopedDepartments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
              {registerError && (
                <p className="text-[11px] text-rose-600 font-medium">{registerError}</p>
              )}
              <button
                type="button"
                disabled={isRegisteringNonEmp}
                onClick={handleRegisterNonEmployee}
                className="w-full py-2 px-3 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
              >
                {isRegisteringNonEmp && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>
                  {isRegisteringNonEmp ? 'Registering…' : 'Save Non-Employee Profile'}
                </span>
              </button>
            </div>
          )}

          <div className="space-y-1.5 text-xs text-ink">
            {hasExistingReporter && (
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={replaceReporter}
                  onChange={(e) => setReplaceReporter(e.target.checked)}
                  disabled={isSubmitting}
                  className="rounded border-line"
                />
                <span>
                  Replace &ldquo;Reported By&rdquo; ({ticket.reporterName}) with{' '}
                  {ticket.requestor}
                </span>
              </label>
            )}
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={grantConfirm}
                onChange={(e) => setGrantConfirm(e.target.checked)}
                disabled={isSubmitting}
                className="rounded border-line"
              />
              <span>
                Also grant original reporter permission to confirm/reopen closure
              </span>
            </label>
          </div>

          {submitError && (
            <p className="text-[11px] text-rose-600 font-medium">{submitError}</p>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={isSubmitting || isRegisteringNonEmp || !target}
              className="px-3.5 py-1.5 rounded-xl bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 press-fx"
            >
              {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Confirm Reassignment</span>
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
