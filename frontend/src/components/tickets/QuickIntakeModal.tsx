// @spec SR-04: Authenticated walk-in / Viber intake using the unified directory lookup.
import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, X } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { TASK_CATEGORIES } from '../../constants/domain';
import type { TaskCategoryCode } from '../../types/ticket';
import { formatPersonNameLastFirst } from '../../utils/nameFormat';
import { DuplicateNameWarning } from '../common/DuplicateNameWarning';
import { useQuickIntake } from './useQuickIntake';

const fieldClass = 'w-full px-3 py-2 bg-canvas border border-line rounded-xl text-sm text-ink';

export const QuickIntakeModal = () => {
  const form = useQuickIntake();
  const setActiveView = useAppStore((state) => state.setActiveView);
  const setSelectedTicketId = useAppStore((state) => state.setSelectedTicketId);
  const copyTicketShareLink = useAppStore((state) => state.copyTicketShareLink);
  const dictionaries = useAppStore((state) => state.serverDictionaries);

  // Handle ESC key dismiss
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && form.isOpen && !form.isSubmitting) {
        form.close();
      }
    };
    if (form.isOpen) {
      window.addEventListener('keydown', handleKeyDown);
      return () => window.removeEventListener('keydown', handleKeyDown);
    }
  }, [form.isOpen, form.isSubmitting, form.close]);

  if (!form.isOpen) return null;
  const ticket = form.createdTicket;
  const tasks = dictionaries?.tasks ?? TASK_CATEGORIES;

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
      <div className="absolute inset-0" onClick={() => !form.isSubmitting && form.close()} aria-hidden="true" />
      <section role="dialog" aria-modal="true" aria-labelledby="quick-intake-title"
        className="relative w-full max-w-lg flex flex-col max-h-[85vh] overflow-hidden bg-surface border border-line rounded-3xl shadow-2xl">
        <header className="px-6 py-4 bg-canvas border-b border-line flex items-center justify-between shrink-0">
          <div>
            <h2 id="quick-intake-title" className="text-sm font-bold text-ink">
              {ticket ? 'Ticket Created' : 'Log Walk-In / Viber Support Ticket'}
            </h2>
            <p className="text-xs text-ink-subtle">
              {ticket
                ? 'Saved to the support queue.'
                : 'Search an employee or non-employee, then describe the issue.'}
            </p>
          </div>
          <button type="button" onClick={form.close} disabled={form.isSubmitting} aria-label="Close intake"
            className="p-2 text-ink-subtle disabled:opacity-50"><X className="w-4 h-4" /></button>
        </header>
        {ticket ? (
          <div className="p-6 space-y-4 flex-1 overflow-y-auto">
            <CheckCircle2 className="w-10 h-10 text-emerald-600" />
            <p className="font-bold text-ink">{ticket.ticketCode} created successfully</p>
            <p className="text-sm text-ink-subtle">
              Created for {ticket.requestor}
              {ticket.employeeId ? ` (Employee ID ${ticket.employeeId})` : ''}.
              {ticket.reporterName && ticket.reporterName !== ticket.requestor
                ? ` Reported by ${ticket.reporterName}.`
                : ''}
            </p>
            <p className="text-sm text-ink">{ticket.task} · {ticket.mode === 'REM' ? 'Remote' : 'On-Site'}</p>
            <p className="text-sm text-ink-subtle whitespace-pre-wrap break-words">{ticket.description}</p>
            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <button type="button" onClick={() => void copyTicketShareLink(ticket.ticketCode)} className="px-4 py-2 border border-line rounded-xl text-sm text-ink">Copy Ticket Link</button>
              <button type="button" onClick={form.reset} className="px-4 py-2 border border-line rounded-xl text-sm text-ink">Log Another</button>
              <button type="button" onClick={() => {
                setSelectedTicketId(ticket.id);
                setActiveView('workbench');
                form.close();
              }} className="px-4 py-2 bg-orange-500 text-white rounded-xl text-sm">Open in Workbench</button>
            </div>
          </div>
        ) : (
          <form onSubmit={form.handleSubmit} className="flex-1 flex flex-col min-h-0 overflow-hidden">
            <div className={`flex-1 overflow-y-auto overflow-x-hidden p-6 space-y-4 min-h-0 ${form.isSubmitting ? 'opacity-70 pointer-events-none' : ''}`}>
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-baseline gap-2 min-w-0">
                    <label htmlFor="quick-intake-requester" className="text-xs font-semibold text-ink">
                      Employee ID
                    </label>
                    <span className="text-[11px] text-ink-subtle truncate">ID, NE-ref, or name</span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      form.showRegisterNonEmp
                        ? form.setShowRegisterNonEmp(false)
                        : form.openRegisterNonEmployee()
                    }
                    className="text-xs font-bold text-orange-600 hover:underline shrink-0"
                  >
                    {form.showRegisterNonEmp ? 'Cancel Registration' : '+ Register Non-Employee'}
                  </button>
                </div>

                <input
                  id="quick-intake-requester"
                  autoFocus
                  required={!form.selectedNonEmployee && !form.showRegisterNonEmp}
                  type="text"
                  maxLength={150}
                  value={form.employeeId}
                  onChange={(event) => form.changeEmployeeId(event.target.value)}
                  placeholder="e.g. 1042, NE-0001, or search name…"
                  aria-describedby="quick-intake-lookup"
                  className={fieldClass}
                />

                {form.nameMatches.length > 0 && !form.showRegisterNonEmp && (
                  <ul
                    role="listbox"
                    aria-label="Matching requesters"
                    className="max-h-56 overflow-y-auto rounded-xl border border-line bg-surface shadow-lg divide-y divide-line"
                  >
                    {form.nameMatches.map((match) => {
                      const key = `${match.kind}-${match.data.id}`;
                      const locName =
                        match.kind === 'employee'
                          ? match.data.location_name
                          : (dictionaries?.locations ?? []).find((l) => l.id === match.data.location_id)?.name ?? '';
                      const deptName =
                        match.kind === 'employee'
                          ? match.data.department_name
                          : (dictionaries?.departments ?? []).find((d) => d.id === match.data.department_id)?.name ?? '';
                      const ident =
                        match.kind === 'employee'
                          ? `ID #${match.data.employee_id}`
                          : (match.data.external_ref || 'NE');
                      return (
                        <li key={key} role="option" aria-selected={false}>
                          <button
                            type="button"
                            onClick={() => form.selectNameMatch(match)}
                            className="w-full px-3 py-2 text-left hover:bg-orange-50 dark:hover:bg-orange-500/10 flex items-center justify-between gap-2 transition-colors"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-ink truncate">
                                {match.data.full_name}
                              </div>
                              <div className="text-[11px] text-ink-subtle truncate">
                                {ident}
                                {locName || deptName ? ` · ${[locName, deptName].filter(Boolean).join(' — ')}` : ''}
                              </div>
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
                        </li>
                      );
                    })}
                  </ul>
                )}

                {!form.showRegisterNonEmp && (
                  <div id="quick-intake-lookup" role="status" className="text-xs text-ink-subtle flex flex-wrap items-center gap-x-2 gap-y-1">
                    {form.lookupMessage && <span>{form.lookupMessage}</span>}
                    {!form.employee && !form.selectedNonEmployee && !form.lookupPending && /^[0-9]{1,50}$/.test(form.employeeId.trim()) && (
                      <button type="button" onClick={form.retryLookup} className="underline text-ink">Retry lookup</button>
                    )}
                    {!form.employee && !form.selectedNonEmployee && !form.lookupPending && form.lookupNotFound && (
                      <button
                        type="button"
                        onClick={form.openRegisterNonEmployee}
                        className="font-semibold text-orange-600 hover:underline"
                      >
                        Register as Non-Employee (Auto NE-ID)
                      </button>
                    )}
                  </div>
                )}
              </div>

              {form.showRegisterNonEmp ? (
                <div className="space-y-2.5 p-3 rounded-2xl bg-canvas border border-line">
                  <span className="text-xs font-semibold text-ink block">Register Authorized Non-Employee</span>
                  <input
                    type="text"
                    placeholder="Full name (e.g. Reyes, Alex)"
                    value={form.newNonEmpName}
                    onChange={(e) => form.setNewNonEmpName(e.target.value)}
                    onBlur={() => form.setNewNonEmpName((prev) => formatPersonNameLastFirst(prev))}
                    className={fieldClass}
                  />
                  <DuplicateNameWarning
                    fullName={form.newNonEmpName}
                    locationId={form.newNonEmpLocationId}
                    departmentId={form.newNonEmpDeptId}
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="email"
                      placeholder="Email (optional)"
                      value={form.newNonEmpEmail}
                      onChange={(e) => form.setNewNonEmpEmail(e.target.value)}
                      className={fieldClass}
                    />
                    <input
                      type="text"
                      placeholder="External Ref (blank = auto NE-XXXX)"
                      value={form.newNonEmpRef}
                      onChange={(e) => form.setNewNonEmpRef(e.target.value)}
                      className={fieldClass}
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <select
                      aria-label="Non-employee company"
                      value={form.newNonEmpCompanyId}
                      onChange={(e) => form.setNewNonEmpCompanyId(e.target.value)}
                      className={fieldClass}
                    >
                      {(dictionaries?.companies ?? []).map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                    <select
                      aria-label="Non-employee location"
                      value={form.newNonEmpLocationId}
                      onChange={(e) => form.setNewNonEmpLocationId(e.target.value)}
                      className={fieldClass}
                    >
                      {(dictionaries?.locations ?? []).map((l) => (
                        <option key={l.id} value={l.id}>{l.name}</option>
                      ))}
                    </select>
                    <select
                      aria-label="Non-employee department"
                      value={form.newNonEmpDeptId}
                      onChange={(e) => form.setNewNonEmpDeptId(e.target.value)}
                      className={fieldClass}
                    >
                      {form.scopedDepartments.map((d) => (
                        <option key={d.id} value={d.id}>{d.name}</option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="button"
                    disabled={form.isRegisteringNonEmp}
                    onClick={form.handleRegisterNonEmployee}
                    className="w-full py-2 px-3 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold disabled:opacity-50"
                  >
                    {form.isRegisteringNonEmp ? 'Registering…' : 'Save Non-Employee Profile'}
                  </button>
                </div>
              ) : form.selectedNonEmployee ? (
                <div className="space-y-2.5 p-3 rounded-2xl bg-canvas border border-line">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-ink truncate">
                          {form.selectedNonEmployee.full_name}
                        </span>
                        <span className="shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold border bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30">
                          Non-Employee
                        </span>
                      </div>
                      {form.selectedNonEmployee.external_ref && (
                        <p className="text-[11px] text-ink-subtle mt-0.5">
                          Assigned Non-Employee Ref:{' '}
                          <strong className="font-mono text-ink">{form.selectedNonEmployee.external_ref}</strong>
                          {form.selectedNonEmployee.email ? ' (usable on /report)' : ' (add email to enable /report)'}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={form.clearRequester}
                      className="text-xs font-semibold text-ink-subtle hover:text-ink underline shrink-0"
                    >
                      Clear
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-[11px] font-semibold text-ink">
                      Ticket Terminal Hub
                      <select
                        aria-label="Ticket Terminal Hub"
                        value={form.nonEmpTicketLocationId}
                        onChange={(e) => {
                          const nextLocId = e.target.value;
                          form.setNonEmpTicketLocationId(nextLocId);
                          if (!dictionaries) return;
                          const mappings = (dictionaries.location_departments || []).filter(
                            (ld) => ld.location_id === nextLocId
                          );
                          const valid =
                            mappings.length > 0
                              ? dictionaries.departments.filter(
                                  (d) =>
                                    mappings.some((m) => m.department_id === d.id) ||
                                    d.code.toUpperCase() === 'NA' ||
                                    d.name.trim().toUpperCase() === 'N/A'
                                )
                              : dictionaries.departments;
                          if (valid.length > 0 && !valid.some((d) => d.id === form.nonEmpTicketDeptId)) {
                            form.setNonEmpTicketDeptId(valid[0].id);
                          }
                        }}
                        className={fieldClass + ' mt-1'}
                      >
                        {(dictionaries?.locations ?? []).map((loc) => (
                          <option key={loc.id} value={loc.id}>
                            {loc.name} ({loc.code})
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="text-[11px] font-semibold text-ink">
                      Ticket Department
                      <select
                        aria-label="Ticket Department"
                        value={form.nonEmpTicketDeptId}
                        onChange={(e) => form.setNonEmpTicketDeptId(e.target.value)}
                        className={fieldClass + ' mt-1'}
                      >
                        {form.nonEmpTicketScopedDepartments.map((dept) => (
                          <option key={dept.id} value={dept.id}>
                            {dept.name} ({dept.code})
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  {[
                    ['Requestor', form.employee?.full_name],
                    ['Company', form.employee?.company_name],
                    ['Terminal Hub', form.employee?.location_name],
                    ['Department', form.employee?.department_name],
                  ].map(([label, value]) => (
                    <label key={label} className="text-xs text-ink-subtle">{label}
                      <input readOnly value={value ?? ''} placeholder="From employee profile" className={fieldClass + ' mt-1'} />
                    </label>
                  ))}
                </div>
              )}

              <label className="block text-xs font-semibold text-ink">
                Focal Reporter Employee ID (optional)
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={50}
                  value={form.reporterEmployeeId}
                  onChange={(e) => form.setReporterEmployeeId(e.target.value)}
                  placeholder="If reported on behalf of requester (e.g. 1042)"
                  className={fieldClass + ' mt-1'}
                />
              </label>
              <label className="block min-w-0 text-xs font-semibold text-ink">Issue / Task Category
                <select value={form.taskCode} onChange={(event) => form.setTaskCode(event.target.value as TaskCategoryCode)} className={fieldClass + ' mt-1 min-w-0 max-w-full truncate'}>
                  {tasks.map((task) => <option key={task.code} value={task.code}>{task.name}</option>)}
                </select>
              </label>
              <label className="block text-xs font-semibold text-ink">Support Mode
                <select value={form.mode} onChange={(event) => form.setMode(event.target.value === 'REM' ? 'REM' : 'SITE')} className={fieldClass + ' mt-1'}>
                  <option value="REM">Remote</option><option value="SITE">On-Site</option>
                </select>
              </label>
              <label className="block text-xs font-semibold text-ink">
                Specific Site / Booth / Area (optional)
                <input
                  type="text"
                  maxLength={150}
                  value={form.siteLocation}
                  onChange={(e) => form.setSiteLocation(e.target.value)}
                  placeholder="e.g. Dispatch Window 2, Accounting Room, Booth 4"
                  className={fieldClass + ' mt-1'}
                />
              </label>

              <label className="block text-xs font-semibold text-ink">Technical Symptoms &amp; Details
                <textarea maxLength={20000} rows={3} value={form.description}
                  onChange={(event) => form.setDescription(event.target.value)} aria-describedby="quick-intake-details-help"
                  placeholder="Optional: describe the issue, booth number, or error message…" className={fieldClass + ' mt-1'} />
              </label>
              <p id="quick-intake-details-help" className="text-xs text-ink-subtle">Optional (up to 20,000 characters). Leave blank if not needed.</p>
              {form.error && <p role="alert" className="text-sm text-red-600">{form.error}</p>}
            </div>

            <div className="px-6 py-4 border-t border-line bg-canvas flex justify-end gap-2 shrink-0">
              <button type="button" onClick={form.close} disabled={form.isSubmitting} className="px-4 py-2 rounded-xl border border-line text-sm text-ink hover:bg-surface disabled:opacity-50">Cancel</button>
              <button type="submit" disabled={!form.canSubmit || form.isSubmitting}
                className="px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-sm font-semibold disabled:opacity-50">
                {form.isSubmitting ? 'Adding to Queue…' : 'Add Ticket to Queue'}
              </button>
            </div>
          </form>
        )}
      </section>
    </div>, document.body,
  );
};
