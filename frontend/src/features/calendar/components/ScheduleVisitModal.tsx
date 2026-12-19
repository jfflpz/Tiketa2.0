import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import axios from 'axios';
import {
  CalendarClock,
  CheckCircle2,
  Loader2,
  MapPin,
  Search,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  directoryApi,
  extractApiErrorMessage,
  type EmployeeLookupResult,
  type RequesterItem,
} from '../../../api/client';
import { useAppStore } from '../../../store/useAppStore';
import { TASK_CATEGORIES } from '../../../constants/domain';
import type { BranchScheduleCreateInput, BranchScheduleItem, CalendarStaffItem } from '../../../types/calendar';
import type { SupportMode } from '../../../types/ticket';
import { getManilaDateIso } from '../../../utils/manilaDate';

const VISIT_TYPE_PRESETS = ['Branch Visit', 'PMS', 'Hardware Setup', 'Network Audit'] as const;

export interface UnscheduledTicketOption {
  ticketId: string;
  ticketCode: string;
  locationName: string;
  requestorName: string;
  taskLabel: string;
  description?: string;
  assignedTechId?: string | null;
  assignedTechName?: string | null;
  scheduledDate?: string | null;
  status: string;
  mode?: string | null;
}

export interface ScheduleVisitModalProps {
  isOpen: boolean;
  editingSchedule: BranchScheduleItem | null;
  initialDate: string;
  staffList: CalendarStaffItem[];
  isLead?: boolean;
  unscheduledTickets?: UnscheduledTicketOption[];
  onScheduleExistingTicket?: (payload: {
    ticketId: string;
    scheduledDate: string;
    technicianId?: string;
    reason?: string | null;
  }) => Promise<boolean>;
  onClose: () => void;
  onCreate: (payload: BranchScheduleCreateInput) => Promise<boolean>;
  onUpdate: (
    scheduleId: string,
    payload: {
      technician_id?: string;
      location_id?: string;
      scheduled_date?: string;
      visit_type?: string;
      notes?: string | null;
    }
  ) => Promise<boolean>;
}

export const ScheduleVisitModal: React.FC<ScheduleVisitModalProps> = ({
  isOpen,
  editingSchedule,
  initialDate,
  staffList,
  isLead = true,
  unscheduledTickets = [],
  onScheduleExistingTicket,
  onClose,
  onCreate,
  onUpdate,
}) => {
  const serverDictionaries = useAppStore((state) => state.serverDictionaries);
  const fetchDictionaries = useAppStore((state) => state.fetchDictionaries);

  const [createMode, setCreateMode] = useState<'EXISTING' | 'NEW'>('NEW');
  const [existingFilter, setExistingFilter] = useState<'ALL' | 'NEEDS_DATE' | 'SCHEDULED'>('ALL');
  const [ticketSearch, setTicketSearch] = useState('');
  const [selectedExistingId, setSelectedExistingId] = useState('');
  const [existingReason, setExistingReason] = useState('');

  const [techId, setTechId] = useState('');
  const [scheduledDate, setScheduledDate] = useState(initialDate);
  const [visitType, setVisitType] = useState('Branch Visit');
  const [mode, setMode] = useState<SupportMode>('SITE');
  const [taskCode, setTaskCode] = useState<string>('PC-PMS');
  const [description, setDescription] = useState('');

  // Site / Walk-in requester context (mirrored after QuickIntakeModal)
  const [requesterMode, setRequesterMode] = useState<'branch' | 'employee' | 'nonemployee'>('branch');
  const [companyId, setCompanyId] = useState('');
  const [locationId, setLocationId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [contactName, setContactName] = useState('');
  const [reporterEmployeeId, setReporterEmployeeId] = useState('');

  // Employee lookup state
  const [employeeId, setEmployeeId] = useState('');
  const [employee, setEmployee] = useState<EmployeeLookupResult | null>(null);
  const [lookupStatus, setLookupStatus] = useState('');
  const [isLookingUp, setIsLookingUp] = useState(false);
  const lookupSeqRef = useRef(0);

  // Non-employee requester lookup
  const [nonEmployees, setNonEmployees] = useState<RequesterItem[]>([]);
  const [selectedNonEmpId, setSelectedNonEmpId] = useState('');
  const [isLoadingNonEmps, setIsLoadingNonEmps] = useState(false);

  const [formError, setFormError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isEditing = Boolean(editingSchedule);

  const needsDateCount = useMemo(
    () => unscheduledTickets.filter((t) => !t.scheduledDate).length,
    [unscheduledTickets]
  );
  const scheduledTicketCount = useMemo(
    () => unscheduledTickets.filter((t) => Boolean(t.scheduledDate)).length,
    [unscheduledTickets]
  );

  const filteredUnscheduledTickets = useMemo(() => {
    const q = ticketSearch.trim().toLowerCase();
    return unscheduledTickets.filter((t) => {
      if (existingFilter === 'NEEDS_DATE' && t.scheduledDate) return false;
      if (existingFilter === 'SCHEDULED' && !t.scheduledDate) return false;
      if (!q) return true;
      return (
        t.ticketCode.toLowerCase().includes(q) ||
        t.locationName.toLowerCase().includes(q) ||
        t.requestorName.toLowerCase().includes(q) ||
        t.taskLabel.toLowerCase().includes(q) ||
        (t.description || '').toLowerCase().includes(q) ||
        (t.assignedTechName || '').toLowerCase().includes(q)
      );
    });
  }, [unscheduledTickets, ticketSearch, existingFilter]);

  const selectedExistingTicket = useMemo(
    () => unscheduledTickets.find((t) => t.ticketId === selectedExistingId) || null,
    [unscheduledTickets, selectedExistingId]
  );

  const assignableStaff = useMemo(
    () =>
      staffList.filter(
        (m) =>
          (m.role === 'it' || m.role === 'intern' || m.role === 'admin') &&
          m.full_name.trim().toLowerCase() !== 'general it pool'
      ),
    [staffList]
  );

  const tasks = serverDictionaries?.tasks ?? TASK_CATEGORIES;
  const companies = serverDictionaries?.companies ?? [];
  const locations = serverDictionaries?.locations ?? [];
  const departments = serverDictionaries?.departments ?? [];

  const scopedDepartments = useMemo(() => {
    if (!locationId || !serverDictionaries?.location_departments?.length) {
      return departments;
    }
    const allowed = new Set(
      serverDictionaries.location_departments
        .filter((ld) => ld.location_id === locationId)
        .map((ld) => ld.department_id)
    );
    const matching = departments.filter((d) => allowed.has(d.id));
    return matching.length > 0 ? matching : departments;
  }, [locationId, departments, serverDictionaries?.location_departments]);

  useEffect(() => {
    if (isOpen && !serverDictionaries) {
      fetchDictionaries();
    }
  }, [isOpen, serverDictionaries, fetchDictionaries]);

  // Seed / reset form whenever modal opens
  useEffect(() => {
    if (!isOpen) return;
    setFormError('');
    if (editingSchedule) {
      setCreateMode('NEW');
      setTechId(editingSchedule.technician_id);
      setLocationId(editingSchedule.location_id);
      setScheduledDate(editingSchedule.scheduled_date);
      setVisitType(editingSchedule.visit_type);
      setDescription(editingSchedule.notes || '');
      setRequesterMode('branch');
    } else {
      const canUseExisting = Boolean(onScheduleExistingTicket);
      const hasNeedsDate = unscheduledTickets.some((t) => !t.scheduledDate);
      setCreateMode(
        canUseExisting && (!isLead || hasNeedsDate) ? 'EXISTING' : 'NEW'
      );
      setExistingFilter('ALL');
      setTicketSearch('');
      setSelectedExistingId('');
      setExistingReason('');
      setTechId(assignableStaff[0]?.id || '');
      setScheduledDate(initialDate);
      setVisitType('Branch Visit');
      setMode('SITE');
      setTaskCode(tasks.some((t) => t.code === 'PC-PMS') ? 'PC-PMS' : tasks[0]?.code || 'PRN-TS');
      setDescription('');
      setRequesterMode('branch');
      setCompanyId(companies[0]?.id || '');
      setLocationId(locations[0]?.id || '');
      setContactName('');
      setReporterEmployeeId('');
      setEmployeeId('');
      setEmployee(null);
      setLookupStatus('');
      setSelectedNonEmpId('');
    }
  }, [isOpen, editingSchedule, initialDate]);

  // Ensure default company / location / scoped department once dictionaries finish loading
  useEffect(() => {
    if (!isOpen || isEditing) return;
    if (!companyId && companies.length > 0) setCompanyId(companies[0].id);
    if (!locationId && locations.length > 0) setLocationId(locations[0].id);
  }, [isOpen, isEditing, companyId, locationId, companies, locations]);

  useEffect(() => {
    if (!isOpen || isEditing) return;
    if (scopedDepartments.length > 0 && !scopedDepartments.some((d) => d.id === departmentId)) {
      setDepartmentId(scopedDepartments[0].id);
    }
  }, [isOpen, isEditing, scopedDepartments, departmentId]);

  // Lookup employee profile by numeric ID when in employee mode
  useEffect(() => {
    if (!isOpen || requesterMode !== 'employee') return;
    const seq = ++lookupSeqRef.current;
    const clean = employeeId.trim();
    setEmployee(null);
    if (!/^[0-9]{1,50}$/.test(clean)) {
      setLookupStatus(clean ? 'Enter 1–50 digits only.' : 'Enter an Employee ID to auto-fill requester & station.');
      setIsLookingUp(false);
      return;
    }
    let cancelled = false;
    setIsLookingUp(true);
    setLookupStatus('Looking up employee...');
    const timer = window.setTimeout(async () => {
      try {
        const res = await directoryApi.lookupEmployee(clean);
        if (cancelled || seq !== lookupSeqRef.current) return;
        if (!res.is_active) {
          setLookupStatus('Employee profile is inactive.');
          return;
        }
        setEmployee(res);
        setCompanyId(res.company_id);
        setLocationId(res.location_id);
        setDepartmentId(res.department_id);
        setLookupStatus(`Matched ${res.full_name} • ${res.location_name} (${res.department_name})`);
      } catch (err: unknown) {
        if (cancelled || seq !== lookupSeqRef.current) return;
        setLookupStatus(
          axios.isAxiosError(err) && err.response?.status === 404
            ? 'No active employee found with that ID.'
            : extractApiErrorMessage(err, 'Lookup failed')
        );
      } finally {
        if (!cancelled && seq === lookupSeqRef.current) setIsLookingUp(false);
      }
    }, 280);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [employeeId, isOpen, requesterMode]);

  // Load non-employees list when needed
  useEffect(() => {
    if (!isOpen || requesterMode !== 'nonemployee' || nonEmployees.length > 0) return;
    let cancelled = false;
    setIsLoadingNonEmps(true);
    directoryApi
      .listRequesters({ requester_type: 'nonemployee', limit: 50 })
      .then((list) => {
        if (!cancelled) setNonEmployees(list);
      })
      .catch(() => {
        if (!cancelled) setNonEmployees([]);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingNonEmps(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, requesterMode, nonEmployees.length]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen || typeof document === 'undefined') return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const todayManila = getManilaDateIso(0);
    if (!scheduledDate) {
      setFormError('Scheduled date is required.');
      return;
    }
    const isDateChanged = !editingSchedule || editingSchedule.scheduled_date !== scheduledDate;
    if (isDateChanged && scheduledDate < todayManila) {
      setFormError('Scheduled date cannot be in the past.');
      return;
    }

    if (!editingSchedule && createMode === 'EXISTING' && onScheduleExistingTicket) {
      if (!selectedExistingTicket) {
        setFormError('Select a ticket to schedule or reschedule on the calendar.');
        return;
      }
      if (!selectedExistingTicket.assignedTechId && !techId) {
        setFormError('Select a technician to assign this ticket to.');
        return;
      }
      if (selectedExistingTicket.scheduledDate && selectedExistingTicket.scheduledDate === scheduledDate) {
        setFormError('Proposed date matches the ticket’s current scheduled date.');
        return;
      }
      setIsSubmitting(true);
      try {
        const ok = await onScheduleExistingTicket({
          ticketId: selectedExistingTicket.ticketId,
          scheduledDate,
          technicianId: selectedExistingTicket.assignedTechId ? undefined : techId,
          reason: selectedExistingTicket.scheduledDate ? existingReason.trim() || null : undefined,
        });
        if (ok) onClose();
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (!techId || !locationId || !scheduledDate) {
      setFormError('Technician, target branch, and scheduled date are required.');
      return;
    }

    if (editingSchedule) {
      setIsSubmitting(true);
      try {
        const ok = await onUpdate(editingSchedule.id, {
          technician_id: techId,
          location_id: locationId,
          scheduled_date: scheduledDate,
          visit_type: visitType.trim() || 'Branch Visit',
          notes: description.trim() || null,
        });
        if (ok) onClose();
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    const details = description.trim();
    if (details.length < 10) {
      setFormError('Please provide at least 10 characters explaining the reason and tasks for this site visit.');
      return;
    }
    if (requesterMode === 'employee' && (!employee || isLookingUp)) {
      setFormError('Please wait for or match a valid registered employee ID, or switch to Branch Site Visit.');
      return;
    }
    if (requesterMode === 'nonemployee' && !selectedNonEmpId) {
      setFormError('Please select a non-employee requester, or switch to Branch Site Visit.');
      return;
    }

    const cleanReporter = reporterEmployeeId.trim();
    if (cleanReporter && !/^[0-9]{1,50}$/.test(cleanReporter)) {
      setFormError('Focal Reporter Employee ID must be numeric digits only.');
      return;
    }

    setIsSubmitting(true);
    try {
      const ok = await onCreate({
        technician_id: techId,
        location_id: locationId,
        scheduled_date: scheduledDate,
        visit_type: visitType.trim() || 'Branch Visit',
        notes: details.slice(0, 500),
        company_id: companyId || null,
        department_id: departmentId || null,
        employee_id: requesterMode === 'employee' ? employee!.employee_id : null,
        requester_id: requesterMode === 'nonemployee' ? selectedNonEmpId : null,
        reporter_employee_id: cleanReporter || null,
        requester_name:
          requesterMode === 'branch' && contactName.trim() ? contactName.trim() : null,
        task_code: taskCode,
        mode,
        description: details,
        create_ticket: true,
      });
      if (ok) onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs animate-fade-in overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sched-visit-modal-title"
    >
      <div
        className="fixed inset-0"
        onClick={() => !isSubmitting && onClose()}
        aria-hidden="true"
      />
      <form
        onSubmit={handleSubmit}
        noValidate
        onClick={(e) => e.stopPropagation()}
        className="relative z-10 w-full max-w-xl max-h-[90vh] flex flex-col bg-surface border border-line rounded-3xl shadow-2xl overflow-hidden my-auto animate-scale-up"
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 bg-canvas border-b border-line shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-2xl bg-orange-500 text-white flex items-center justify-center shadow-sm shrink-0">
              <CalendarClock className="w-4.5 h-4.5" />
            </div>
            <div>
              <h3 id="sched-visit-modal-title" className="text-sm font-extrabold text-ink">
                {isEditing
                  ? 'Edit Scheduled Visit'
                  : createMode === 'EXISTING'
                    ? 'Schedule Existing Ticket'
                    : 'Schedule Technician Visit & Dispatch Ticket'}
              </h3>
              <p className="text-[11px] text-ink-subtle">
                {isEditing
                  ? 'Adjust technician assignment, date, branch, or notes.'
                  : createMode === 'EXISTING'
                    ? 'Pick an unscheduled ticket and set its planned visit date on the calendar.'
                    : 'Creates both a calendar entry and an assigned ticket in the technician’s workbench.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            className="p-1.5 rounded-xl text-ink-faint hover:text-ink hover:bg-line-subtle transition-colors"
            aria-label="Close schedule modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-6 overflow-y-auto min-h-0 flex-1 space-y-4 text-xs">
          {!isEditing && onScheduleExistingTicket && (
            <div className="flex items-center gap-1 p-1 rounded-2xl bg-canvas border border-line">
              <button
                type="button"
                onClick={() => {
                  setFormError('');
                  setCreateMode('EXISTING');
                }}
                className={`flex-1 py-1.5 px-3 rounded-xl text-xs font-bold transition-colors ${
                  createMode === 'EXISTING'
                    ? 'bg-orange-500 text-white shadow-xs'
                    : 'text-ink-subtle hover:text-ink'
                }`}
              >
                Schedule Existing Ticket ({unscheduledTickets.length})
              </button>
              {isLead && (
                <button
                  type="button"
                  onClick={() => {
                    setFormError('');
                    setCreateMode('NEW');
                  }}
                  className={`flex-1 py-1.5 px-3 rounded-xl text-xs font-bold transition-colors ${
                    createMode === 'NEW'
                      ? 'bg-orange-500 text-white shadow-xs'
                      : 'text-ink-subtle hover:text-ink'
                  }`}
                >
                  Create New Visit
                </button>
              )}
            </div>
          )}

          {!isEditing && createMode === 'EXISTING' && onScheduleExistingTicket ? (
            <div className="space-y-4">
              <div>
                <label htmlFor="sched-existing-date-input" className="block font-bold text-ink mb-1">
                  Planned Visit Date *
                </label>
                <input
                  id="sched-existing-date-input"
                  type="date"
                  required
                  min={getManilaDateIso(0)}
                  value={scheduledDate}
                  onChange={(e) => setScheduledDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-canvas border border-line text-ink font-semibold focus:outline-none focus:border-orange-500"
                />
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="font-bold text-ink">
                    Tickets ({filteredUnscheduledTickets.length})
                  </label>
                  <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-canvas border border-line text-[11px]">
                    <button
                      type="button"
                      onClick={() => setExistingFilter('ALL')}
                      className={`px-2 py-0.5 rounded-md font-bold transition-colors ${
                        existingFilter === 'ALL'
                          ? 'bg-orange-500 text-white'
                          : 'text-ink-subtle hover:text-ink'
                      }`}
                    >
                      All ({unscheduledTickets.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setExistingFilter('NEEDS_DATE')}
                      className={`px-2 py-0.5 rounded-md font-bold transition-colors ${
                        existingFilter === 'NEEDS_DATE'
                          ? 'bg-orange-500 text-white'
                          : 'text-ink-subtle hover:text-ink'
                      }`}
                    >
                      Needs Date ({needsDateCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setExistingFilter('SCHEDULED')}
                      className={`px-2 py-0.5 rounded-md font-bold transition-colors ${
                        existingFilter === 'SCHEDULED'
                          ? 'bg-orange-500 text-white'
                          : 'text-ink-subtle hover:text-ink'
                      }`}
                    >
                      Scheduled ({scheduledTicketCount})
                    </button>
                  </div>
                </div>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-ink-faint absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={ticketSearch}
                    onChange={(e) => setTicketSearch(e.target.value)}
                    placeholder="Search ticket code, branch, requestor, or issue..."
                    className="w-full pl-8 pr-3 py-2 rounded-xl bg-canvas border border-line text-ink placeholder:text-ink-faint focus:outline-none focus:border-orange-500"
                  />
                </div>

                {filteredUnscheduledTickets.length === 0 ? (
                  <div className="py-8 px-4 rounded-2xl border border-dashed border-line bg-canvas/50 text-center text-ink-subtle">
                    No unscheduled tickets available.
                    {isLead ? ' Switch to "Create New Visit" to dispatch a new visit.' : ''}
                  </div>
                ) : (
                  <div className="space-y-1.5 max-h-[220px] overflow-y-auto pr-1">
                    {filteredUnscheduledTickets.map((opt) => {
                      const isChosen = opt.ticketId === selectedExistingId;
                      return (
                        <button
                          key={opt.ticketId}
                          type="button"
                          onClick={() => setSelectedExistingId(opt.ticketId)}
                          className={`w-full text-left p-3 rounded-2xl border transition-all flex items-start justify-between gap-3 ${
                            isChosen
                              ? 'bg-orange-50 dark:bg-orange-950/35 border-orange-500 ring-1 ring-orange-500'
                              : 'bg-canvas border-line hover:border-orange-300'
                          }`}
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-mono font-extrabold text-ink">
                                {opt.ticketCode}
                              </span>
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-surface border border-line text-ink-muted">
                                {opt.locationName || 'Branch'}
                              </span>
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                  opt.assignedTechId
                                    ? 'bg-sky-100 dark:bg-sky-900/40 text-sky-800 dark:text-sky-200'
                                    : 'bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-200'
                                }`}
                              >
                                {opt.assignedTechId
                                  ? `Assigned: ${opt.assignedTechName || 'Tech'}`
                                  : 'Unassigned'}
                              </span>
                              {opt.scheduledDate && (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-200">
                                  Current: {opt.scheduledDate}
                                </span>
                              )}
                            </div>
                            <div className="font-semibold text-ink truncate">
                              {opt.taskLabel} • {opt.requestorName}
                            </div>
                            {opt.description && (
                              <div className="text-[11px] text-ink-subtle truncate">
                                {opt.description}
                              </div>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {selectedExistingTicket && !selectedExistingTicket.assignedTechId && isLead && (
                <div>
                  <label htmlFor="sched-existing-tech-select" className="block font-bold text-ink mb-1">
                    Assign Technician &amp; Schedule *
                  </label>
                  <select
                    id="sched-existing-tech-select"
                    required
                    value={techId}
                    onChange={(e) => setTechId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-canvas border border-line text-ink font-semibold focus:outline-none focus:border-orange-500"
                  >
                    {assignableStaff.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.full_name} ({s.role.toUpperCase()})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {selectedExistingTicket?.scheduledDate && (
                <div>
                  <label htmlFor="sched-existing-reason" className="block font-bold text-ink mb-1">
                    Reschedule Reason (optional)
                  </label>
                  <input
                    id="sched-existing-reason"
                    type="text"
                    maxLength={250}
                    value={existingReason}
                    onChange={(e) => setExistingReason(e.target.value)}
                    placeholder="e.g., Delayed parts or branch schedule shift..."
                    className="w-full px-3 py-2 rounded-xl bg-canvas border border-line text-ink placeholder:text-ink-faint focus:outline-none focus:border-orange-500"
                  />
                </div>
              )}

              {formError && (
                <p role="alert" className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 font-medium">
                  {formError}
                </p>
              )}
            </div>
          ) : (
            <>
          {/* 1. Technician + Scheduled Date + Mode */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-5 space-y-1.5">
              <label htmlFor="sched-tech-select" className="block font-bold text-ink">
                Assigned Technician *
              </label>
              <select
                id="sched-tech-select"
                required
                value={techId}
                onChange={(e) => setTechId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-canvas border border-line text-ink font-semibold focus:outline-none focus:border-orange-500"
              >
                <option value="">Select technician...</option>
                {assignableStaff.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.full_name} ({m.staff_title || m.role})
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-4 space-y-1.5">
              <label htmlFor="sched-date-input" className="block font-bold text-ink">
                Scheduled Date *
              </label>
              <input
                id="sched-date-input"
                type="date"
                required
                min={editingSchedule && editingSchedule.scheduled_date < getManilaDateIso(0) ? undefined : getManilaDateIso(0)}
                value={scheduledDate}
                onChange={(e) => setScheduledDate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-canvas border border-line text-ink font-mono focus:outline-none focus:border-orange-500"
              />
            </div>

            {!isEditing && (
              <div className="sm:col-span-3 space-y-1.5">
                <span className="block font-bold text-ink">Support Mode</span>
                <div className="grid grid-cols-2 p-1 rounded-xl bg-canvas border border-line gap-1">
                  {(['SITE', 'REM'] as SupportMode[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setMode(m)}
                      className={`py-1 rounded-lg text-[11px] font-bold transition-colors ${
                        mode === m
                          ? 'bg-orange-500 text-white shadow-2xs'
                          : 'text-ink-subtle hover:text-ink'
                      }`}
                    >
                      {m === 'SITE' ? 'On-Site' : 'Remote'}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* 2. Visit Purpose & Presets */}
          <div className="space-y-1.5">
            <label htmlFor="sched-visit-type" className="block font-bold text-ink">
              Visit Purpose / Label *
            </label>
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <input
                id="sched-visit-type"
                type="text"
                required
                maxLength={40}
                value={visitType}
                onChange={(e) => setVisitType(e.target.value)}
                placeholder="e.g. Branch Visit, PMS, POS Replacement"
                className="flex-1 px-3 py-2 rounded-xl bg-canvas border border-line text-ink font-medium focus:outline-none focus:border-orange-500"
              />
              <div className="flex flex-wrap gap-1.5">
                {VISIT_TYPE_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setVisitType(preset)}
                    className={`px-2.5 py-1.5 rounded-xl border text-[10px] font-bold transition-colors ${
                      visitType === preset
                        ? 'bg-orange-500 text-white border-orange-500'
                        : 'bg-canvas text-ink-subtle border-line hover:border-orange-300'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 3. Walk-In Style Requester / Site Scope Selector */}
          {!isEditing ? (
            <div className="p-4 rounded-2xl bg-canvas/80 border border-line space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-ink-subtle flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-orange-500" />
                  <span>Target Site &amp; Requestor Context</span>
                </span>
                <div className="inline-flex p-0.5 rounded-xl bg-surface border border-line gap-0.5">
                  {(
                    [
                      { id: 'branch', label: 'Branch / Site' },
                      { id: 'employee', label: 'Employee ID' },
                      { id: 'nonemployee', label: 'Vendor / Non-Emp' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setRequesterMode(tab.id)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                        requesterMode === tab.id
                          ? 'bg-zinc-900 dark:bg-orange-500 text-white'
                          : 'text-ink-subtle hover:text-ink'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {requesterMode === 'employee' && (
                <div className="space-y-2">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label htmlFor="sched-emp-id" className="block text-[11px] font-semibold text-ink mb-1">
                        Employee ID Number *
                      </label>
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-ink-faint absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          id="sched-emp-id"
                          type="text"
                          inputMode="numeric"
                          value={employeeId}
                          onChange={(e) => setEmployeeId(e.target.value.replace(/\D/g, '').slice(0, 50))}
                          placeholder="e.g. 1042"
                          className="w-full pl-8 pr-3 py-2 rounded-xl bg-surface border border-line text-ink font-semibold focus:outline-none focus:border-orange-500"
                        />
                      </div>
                    </div>
                    <div>
                      <label htmlFor="sched-reporter-id" className="block text-[11px] font-semibold text-ink mb-1">
                        Focal Reporter ID (optional)
                      </label>
                      <input
                        id="sched-reporter-id"
                        type="text"
                        inputMode="numeric"
                        value={reporterEmployeeId}
                        onChange={(e) => setReporterEmployeeId(e.target.value.replace(/\D/g, '').slice(0, 50))}
                        placeholder="Reported by ID..."
                        className="w-full px-3 py-2 rounded-xl bg-surface border border-line text-ink focus:outline-none focus:border-orange-500"
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] text-ink-subtle">
                    {isLookingUp ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-orange-500 shrink-0" />
                    ) : employee ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    ) : (
                      <Users className="w-3.5 h-3.5 text-ink-faint shrink-0" />
                    )}
                    <span>{lookupStatus}</span>
                  </div>
                </div>
              )}

              {requesterMode === 'nonemployee' && (
                <div className="space-y-1.5">
                  <label htmlFor="sched-nonemp-select" className="block text-[11px] font-semibold text-ink">
                    Authorized Non-Employee / Vendor *
                  </label>
                  <select
                    id="sched-nonemp-select"
                    value={selectedNonEmpId}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSelectedNonEmpId(val);
                      const found = nonEmployees.find((r) => r.id === val);
                      if (found) {
                        setCompanyId(found.company_id);
                        setLocationId(found.location_id);
                        setDepartmentId(found.department_id);
                      }
                    }}
                    className="w-full px-3 py-2 rounded-xl bg-surface border border-line text-ink focus:outline-none focus:border-orange-500"
                  >
                    <option value="">
                      {isLoadingNonEmps ? 'Loading profiles...' : 'Select non-employee / vendor...'}
                    </option>
                    {nonEmployees.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.full_name}
                        {r.external_ref ? ` (${r.external_ref})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="space-y-1">
                  <label htmlFor="sched-location-select" className="block text-[11px] font-semibold text-ink">
                    Branch / Hub *
                  </label>
                  <select
                    id="sched-location-select"
                    required
                    value={locationId}
                    onChange={(e) => setLocationId(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-xl bg-surface border border-line text-ink font-semibold focus:outline-none focus:border-orange-500"
                  >
                    <option value="">Select branch...</option>
                    {locations.map((loc) => (
                      <option key={loc.id} value={loc.id}>
                        {loc.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="sched-company-select" className="block text-[11px] font-semibold text-ink">
                    Company
                  </label>
                  <select
                    id="sched-company-select"
                    value={companyId}
                    onChange={(e) => setCompanyId(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-xl bg-surface border border-line text-ink focus:outline-none focus:border-orange-500"
                  >
                    <option value="">Default Company</option>
                    {companies.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="sched-dept-select" className="block text-[11px] font-semibold text-ink">
                    Department
                  </label>
                  <select
                    id="sched-dept-select"
                    value={departmentId}
                    onChange={(e) => setDepartmentId(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-xl bg-surface border border-line text-ink focus:outline-none focus:border-orange-500"
                  >
                    <option value="">Auto-mapped</option>
                    {scopedDepartments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {requesterMode === 'branch' && (
                <div className="space-y-1">
                  <label htmlFor="sched-contact-name" className="block text-[11px] font-semibold text-ink">
                    Site Contact / Requestor Name (optional)
                  </label>
                  <input
                    id="sched-contact-name"
                    type="text"
                    maxLength={150}
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    placeholder="e.g. Branch Manager / Counter Lead (defaults to branch name)"
                    className="w-full px-3 py-2 rounded-xl bg-surface border border-line text-ink focus:outline-none focus:border-orange-500"
                  />
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-1.5">
              <label htmlFor="sched-edit-location-select" className="block font-bold text-ink">
                Branch / Terminal *
              </label>
              <select
                id="sched-edit-location-select"
                required
                value={locationId}
                onChange={(e) => setLocationId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-canvas border border-line text-ink font-semibold focus:outline-none focus:border-orange-500"
              >
                <option value="">Select branch...</option>
                {locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* 4. Task Category (for Create) & Detailed Reason / Instructions */}
          {!isEditing && (
            <div className="space-y-1.5">
              <label htmlFor="sched-task-select" className="block font-bold text-ink">
                Issue / Task Category *
              </label>
              <select
                id="sched-task-select"
                value={taskCode}
                onChange={(e) => setTaskCode(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-canvas border border-line text-ink font-semibold focus:outline-none focus:border-orange-500"
              >
                {tasks.map((t) => (
                  <option key={t.code} value={t.code}>
                    {t.name} ({t.code})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="sched-description-input" className="block font-bold text-ink">
              {isEditing ? 'Visit Notes' : 'Detailed Reason for Site Visit & Scope of Work *'}
            </label>
            <textarea
              id="sched-description-input"
              rows={3}
              required={!isEditing}
              minLength={isEditing ? undefined : 10}
              maxLength={20000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Specify exact reason for going to the site (e.g. Inspect Booth 2 thermal printer cutter jam, run LAN cable check, replace UPS battery)..."
              className="w-full px-3.5 py-2.5 rounded-2xl bg-canvas border border-line text-ink placeholder:text-ink-faint focus:outline-none focus:border-orange-500 resize-none leading-relaxed"
            />
            {!isEditing && (
              <div className="flex items-center justify-between text-[11px] text-ink-subtle">
                <span className="inline-flex items-center gap-1">
                  <UserCheck className="w-3 h-3 text-orange-500" />
                  Dispatches immediately as an In-Progress workbench ticket for this technician.
                </span>
                <span className="font-mono tabular-nums">{description.trim().length} chars</span>
              </div>
            )}
          </div>

          {formError && (
            <p role="alert" className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 font-medium">
              {formError}
            </p>
          )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 px-6 py-4 bg-canvas border-t border-line shrink-0">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-surface hover:bg-line-subtle border border-line text-ink-muted text-xs font-semibold transition-colors disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={
              isSubmitting ||
              !scheduledDate ||
              (!isEditing && createMode === 'EXISTING'
                ? !selectedExistingTicket || (!selectedExistingTicket.assignedTechId && !techId)
                : !techId || !locationId)
            }
            className="px-5 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm transition-colors press-fx"
          >
            {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>
              {isEditing
                ? 'Save Changes'
                : createMode === 'EXISTING'
                  ? selectedExistingTicket?.scheduledDate
                    ? `Reschedule Ticket (${scheduledDate})`
                    : `Schedule Ticket (${scheduledDate})`
                  : 'Schedule & Create Ticket'}
            </span>
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
};
