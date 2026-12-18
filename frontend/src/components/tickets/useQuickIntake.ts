import { useEffect, useRef, useState, type FormEvent } from 'react';
import axios from 'axios';
import {
  directoryApi,
  extractApiErrorMessage,
  type EmployeeLookupResult,
  type RequesterItem,
} from '../../api/client';
import { useAppStore } from '../../store/useAppStore';
import { formatPersonNameLastFirst } from '../../utils/nameFormat';
import type { SupportMode, TaskCategoryCode, Ticket } from '../../types/ticket';

export const useQuickIntake = () => {
  const isOpen = useAppStore((state) => state.isQuickIntakeOpen);
  const setOpen = useAppStore((state) => state.setQuickIntakeOpen);
  const submit = useAppStore((state) => state.quickIntakeApi);
  const fetchDictionaries = useAppStore((state) => state.fetchDictionaries);
  const dictionaries = useAppStore((state) => state.serverDictionaries);

  const [requesterType, setRequesterType] = useState<'employee' | 'nonemployee'>('employee');
  const [employeeId, setEmployeeId] = useState('');
  const [employee, setEmployee] = useState<EmployeeLookupResult | null>(null);
  const [lookupMessage, setLookupMessage] = useState('Enter an employee ID to find their registered profile.');
  const [lookupPending, setLookupPending] = useState(false);
  const [lookupNotFound, setLookupNotFound] = useState(false);
  const [retry, setRetry] = useState(0);

  // Non-employee requester selection & registration (B-E1 / F-E1)
  const [nonEmployeeQuery, setNonEmployeeQuery] = useState('');
  const [nonEmployees, setNonEmployees] = useState<RequesterItem[]>([]);
  const [selectedNonEmployee, setSelectedNonEmployee] = useState<RequesterItem | null>(null);
  const [isLoadingNonEmployees, setIsLoadingNonEmployees] = useState(false);
  const [showRegisterNonEmp, setShowRegisterNonEmp] = useState(false);
  const [newNonEmpName, setNewNonEmpName] = useState('');
  const [newNonEmpEmail, setNewNonEmpEmail] = useState('');
  const [newNonEmpRef, setNewNonEmpRef] = useState('');
  const [newNonEmpCompanyId, setNewNonEmpCompanyId] = useState('');
  const [newNonEmpLocationId, setNewNonEmpLocationId] = useState('');
  const [newNonEmpDeptId, setNewNonEmpDeptId] = useState('');
  const [nonEmpTicketLocationId, setNonEmpTicketLocationId] = useState('');
  const [nonEmpTicketDeptId, setNonEmpTicketDeptId] = useState('');
  const [isRegisteringNonEmp, setIsRegisteringNonEmp] = useState(false);

  // Optional focal-person reporter Employee ID & site location
  const [reporterEmployeeId, setReporterEmployeeId] = useState('');
  const [siteLocation, setSiteLocation] = useState('');

  const [taskCode, setTaskCode] = useState<TaskCategoryCode>('PRN-TS');
  const [mode, setMode] = useState<SupportMode>('REM');
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setSubmitting] = useState(false);
  const [createdTicket, setCreatedTicket] = useState<Ticket | null>(null);
  const lookupSequence = useRef(0);
  const submitting = useRef(false);
  const sessionSequence = useRef(0);

  useEffect(() => {
    if (isOpen) void fetchDictionaries();
    return () => { sessionSequence.current += 1; };
  }, [isOpen, fetchDictionaries]);

  const filterDepartmentsForLocation = (locId: string) => {
    if (!dictionaries) return [];
    const activeMappings = (dictionaries.location_departments || []).filter(
      (ld) => ld.location_id === locId
    );
    if (activeMappings.length === 0) return dictionaries.departments;
    const allowedIds = new Set(activeMappings.map((m) => m.department_id));
    const filtered = dictionaries.departments.filter(
      (d) =>
        allowedIds.has(d.id) ||
        d.code.toUpperCase() === 'NA' ||
        d.name.trim().toUpperCase() === 'N/A'
    );
    return filtered.length > 0 ? filtered : dictionaries.departments;
  };

  // Filter departments to those assigned at the selected location (plus N/A; fall back to all if no mapping seeded)
  const scopedDepartments = filterDepartmentsForLocation(newNonEmpLocationId);
  const nonEmpTicketScopedDepartments = filterDepartmentsForLocation(nonEmpTicketLocationId);

  useEffect(() => {
    if (!selectedNonEmployee) {
      setNonEmpTicketLocationId('');
      setNonEmpTicketDeptId('');
      return;
    }
    setNonEmpTicketLocationId(selectedNonEmployee.location_id || '');
    setNonEmpTicketDeptId(selectedNonEmployee.department_id || '');
  }, [selectedNonEmployee]);

  // Seed default scope IDs for non-employee registration when dictionaries or location change
  useEffect(() => {
    if (!dictionaries) return;
    if (!newNonEmpCompanyId && dictionaries.companies.length > 0) {
      setNewNonEmpCompanyId(dictionaries.companies[0].id);
    }
    if (!newNonEmpLocationId && dictionaries.locations.length > 0) {
      setNewNonEmpLocationId(dictionaries.locations[0].id);
    }
  }, [dictionaries, newNonEmpCompanyId, newNonEmpLocationId]);

  useEffect(() => {
    if (!dictionaries || !newNonEmpLocationId) return;
    const activeMappings = (dictionaries.location_departments || []).filter(
      (ld) => ld.location_id === newNonEmpLocationId
    );
    if (activeMappings.length > 0) {
      const validIds = new Set(activeMappings.map((m) => m.department_id));
      if (!newNonEmpDeptId || !validIds.has(newNonEmpDeptId)) {
        setNewNonEmpDeptId(activeMappings[0].department_id);
      }
    } else if (!newNonEmpDeptId && dictionaries.departments.length > 0) {
      setNewNonEmpDeptId(dictionaries.departments[0].id);
    }
  }, [dictionaries, newNonEmpLocationId, newNonEmpDeptId]);

  useEffect(() => {
    if (!isOpen || requesterType !== 'nonemployee') return;
    let cancelled = false;
    setIsLoadingNonEmployees(true);
    const timer = window.setTimeout(async () => {
      try {
        const list = await directoryApi.listRequesters({
          requester_type: 'nonemployee',
          q: nonEmployeeQuery.trim() || undefined,
          limit: 50,
        });
        if (!cancelled) setNonEmployees(list);
      } catch {
        if (!cancelled) setNonEmployees([]);
      } finally {
        if (!cancelled) setIsLoadingNonEmployees(false);
      }
    }, 200);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [isOpen, requesterType, nonEmployeeQuery]);

  useEffect(() => {
    if (requesterType !== 'employee') return;
    const sequence = ++lookupSequence.current;
    let cancelled = false;
    setEmployee(null);
    setLookupPending(false);
    setLookupNotFound(false);
    const id = employeeId.trim();
    if (!isOpen) return;

    if (/^NE-[0-9]{4,}$/i.test(id)) {
      setLookupPending(true);
      setLookupMessage('Looking up non-employee reference…');
      const timer = window.setTimeout(async () => {
        try {
          const matches = await directoryApi.listRequesters({
            requester_type: 'nonemployee',
            q: id.toUpperCase(),
            limit: 10,
          });
          if (cancelled || sequence !== lookupSequence.current) return;
          const exact = matches.find(
            (r) => (r.external_ref || '').toUpperCase() === id.toUpperCase()
          );
          if (exact) {
            setRequesterType('nonemployee');
            setNonEmployees((prev) =>
              prev.some((p) => p.id === exact.id) ? prev : [exact, ...prev]
            );
            setSelectedNonEmployee(exact);
            setShowRegisterNonEmp(false);
            setLookupMessage('');
            return;
          }
          setLookupNotFound(true);
          setLookupMessage('No active non-employee matches this reference code.');
        } catch (err: unknown) {
          if (cancelled || sequence !== lookupSequence.current) return;
          setLookupMessage(
            extractApiErrorMessage(err, 'Non-employee lookup is unavailable. Please retry.')
          );
        } finally {
          if (!cancelled && sequence === lookupSequence.current) setLookupPending(false);
        }
      }, 300);
      return () => { cancelled = true; window.clearTimeout(timer); };
    }

    if (!/^[0-9]{1,50}$/.test(id)) {
      setLookupMessage(
        id
          ? 'Use 1–50 digits only, without the FS- prefix (or NE-0001 for non-employees).'
          : 'Enter an employee ID to find their registered profile.'
      );
      return;
    }
    setLookupPending(true);
    setLookupMessage('Looking up employee…');
    const timer = window.setTimeout(async () => {
      try {
        const profile = await directoryApi.lookupEmployee(id);
        if (cancelled || sequence !== lookupSequence.current) return;
        if (!profile.is_active || profile.employee_id !== id) {
          setLookupNotFound(true);
          setLookupMessage('No active employee matches this ID. Ask an administrator to add or correct the employee profile, then retry.');
          return;
        }
        setLookupNotFound(false);
        setEmployee(profile);
        setLookupMessage('Registered employee found. Company, terminal and department come from the directory.');
      } catch (err: unknown) {
        if (cancelled || sequence !== lookupSequence.current) return;
        const is404 = axios.isAxiosError(err) && err.response?.status === 404;
        setLookupNotFound(is404);
        setLookupMessage(is404
          ? 'No active employee matches this ID. Ask an administrator to add or correct the employee profile, then retry.'
          : extractApiErrorMessage(err, 'Employee lookup is unavailable. Please retry.'));
      } finally {
        if (!cancelled && sequence === lookupSequence.current) setLookupPending(false);
      }
    }, 300);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [employeeId, isOpen, retry, requesterType]);

  const changeEmployeeId = (value: string) => {
    ++lookupSequence.current;
    setEmployee(null);
    setLookupNotFound(false);
    setError('');
    setEmployeeId(value);
  };
  const reset = () => {
    setRequesterType('employee');
    changeEmployeeId('');
    setLookupNotFound(false);
    setSelectedNonEmployee(null);
    setNonEmpTicketLocationId('');
    setNonEmpTicketDeptId('');
    setNonEmployeeQuery('');
    setShowRegisterNonEmp(false);
    setNewNonEmpName('');
    setNewNonEmpEmail('');
    setNewNonEmpRef('');
    setReporterEmployeeId('');
    setSiteLocation('');
    setDescription('');
    setCreatedTicket(null);
    setTaskCode('PRN-TS');
    setMode('REM');
  };

  const close = () => {
    if (submitting.current) return;
    reset();
    setOpen(false);
  };

  const handleRegisterNonEmployee = async () => {
    if (!newNonEmpName.trim() || !newNonEmpCompanyId || !newNonEmpLocationId || !newNonEmpDeptId) {
      setError('Enter full name and scope (company, terminal, department) to register a non-employee.');
      return;
    }
    setIsRegisteringNonEmp(true);
    setError('');
    try {
      const created = await directoryApi.registerNonEmployeeRequester({
        full_name: formatPersonNameLastFirst(newNonEmpName),
        email: newNonEmpEmail.trim() || null,
        external_ref: newNonEmpRef.trim() || null,
        company_id: newNonEmpCompanyId,
        location_id: newNonEmpLocationId,
        department_id: newNonEmpDeptId,
      });
      setNonEmployees((prev) => [created, ...prev]);
      setSelectedNonEmployee(created);
      setShowRegisterNonEmp(false);
      setNewNonEmpName('');
      setNewNonEmpEmail('');
      setNewNonEmpRef('');
    } catch (err: unknown) {
      setError(extractApiErrorMessage(err, 'Failed to register non-employee requester.'));
    } finally {
      setIsRegisteringNonEmp(false);
    }
  };

  const canSubmit =
    requesterType === 'employee'
      ? Boolean(employee && employee.employee_id === employeeId.trim() && !lookupPending)
      : Boolean(selectedNonEmployee);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting.current || !canSubmit) return;
    const details = description.trim();
    if (details.length > 20000) {
      setError('Technical Symptoms & Details must be 20,000 characters or fewer.');
      return;
    }
    const cleanReporterId = reporterEmployeeId.trim();
    if (cleanReporterId && !/^[0-9]{1,50}$/.test(cleanReporterId)) {
      setError('Focal Reporter Employee ID must be 1–50 digits only.');
      return;
    }

    submitting.current = true;
    setSubmitting(true);
    setError('');
    const session = sessionSequence.current;
    try {
      const ticket = await submit({
        employeeId: requesterType === 'employee' ? employee!.employee_id : undefined,
        requesterId: requesterType === 'nonemployee' ? selectedNonEmployee!.id : undefined,
        reporterEmployeeId: cleanReporterId || undefined,
        locationId:
          requesterType === 'nonemployee' &&
          nonEmpTicketLocationId &&
          nonEmpTicketLocationId !== selectedNonEmployee?.location_id
            ? nonEmpTicketLocationId
            : undefined,
        departmentId:
          requesterType === 'nonemployee' &&
          nonEmpTicketDeptId &&
          nonEmpTicketDeptId !== selectedNonEmployee?.department_id
            ? nonEmpTicketDeptId
            : undefined,
        siteLocation: siteLocation.trim() || undefined,
        taskCode,
        mode,
        description: details,
      });
      if (session !== sessionSequence.current) return;
      if (ticket) setCreatedTicket(ticket);
      else setError('The ticket was not confirmed as saved. Your entries are kept here. Check the error message and queue before retrying.');
    } catch (err: unknown) {
      if (session === sessionSequence.current) setError(extractApiErrorMessage(err, 'Unable to submit the ticket. Your entries have been kept.'));
    } finally {
      submitting.current = false;
      setSubmitting(false);
    }
  };

  return {
    isOpen,
    close,
    reset,
    requesterType,
    setRequesterType,
    employeeId,
    changeEmployeeId,
    employee,
    lookupMessage,
    lookupPending,
    lookupNotFound,
    switchToRegisterNonEmployee: () => {
      setRequesterType('nonemployee');
      setShowRegisterNonEmp(true);
      setNewNonEmpRef('');
      setError('');
    },
    retryLookup: () => { setEmployee(null); setLookupNotFound(false); ++lookupSequence.current; setRetry((value) => value + 1); },
    nonEmployeeQuery,
    setNonEmployeeQuery,
    nonEmployees,
    selectedNonEmployee,
    setSelectedNonEmployee,
    isLoadingNonEmployees,
    showRegisterNonEmp,
    setShowRegisterNonEmp,
    newNonEmpName,
    setNewNonEmpName,
    newNonEmpEmail,
    setNewNonEmpEmail,
    newNonEmpRef,
    setNewNonEmpRef,
    newNonEmpCompanyId,
    setNewNonEmpCompanyId,
    newNonEmpLocationId,
    setNewNonEmpLocationId,
    newNonEmpDeptId,
    setNewNonEmpDeptId,
    scopedDepartments,
    nonEmpTicketLocationId,
    setNonEmpTicketLocationId,
    nonEmpTicketDeptId,
    setNonEmpTicketDeptId,
    nonEmpTicketScopedDepartments,
    isRegisteringNonEmp,
    handleRegisterNonEmployee,
    reporterEmployeeId,
    setReporterEmployeeId,
    siteLocation,
    setSiteLocation,
    taskCode,
    setTaskCode,
    mode,
    setMode,
    description,
    setDescription,
    error,
    isSubmitting,
    createdTicket,
    canSubmit,
    handleSubmit,
  };
};
