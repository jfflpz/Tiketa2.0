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

export type QuickIntakeNameMatch =
  | { kind: 'employee'; data: EmployeeLookupResult }
  | { kind: 'nonemployee'; data: RequesterItem };

const DEFAULT_LOOKUP_MESSAGE = 'Enter an employee ID, NE-ref, or name to find a registered profile.';

export const useQuickIntake = () => {
  const isOpen = useAppStore((state) => state.isQuickIntakeOpen);
  const setOpen = useAppStore((state) => state.setQuickIntakeOpen);
  const submit = useAppStore((state) => state.quickIntakeApi);
  const fetchDictionaries = useAppStore((state) => state.fetchDictionaries);
  const dictionaries = useAppStore((state) => state.serverDictionaries);

  const [employeeId, setEmployeeId] = useState('');
  const [employee, setEmployee] = useState<EmployeeLookupResult | null>(null);
  const [lookupMessage, setLookupMessage] = useState(DEFAULT_LOOKUP_MESSAGE);
  const [lookupPending, setLookupPending] = useState(false);
  const [lookupNotFound, setLookupNotFound] = useState(false);
  const [nameMatches, setNameMatches] = useState<QuickIntakeNameMatch[]>([]);
  const [retry, setRetry] = useState(0);

  // Selected or newly registered non-employee requester
  const [selectedNonEmployee, setSelectedNonEmployee] = useState<RequesterItem | null>(null);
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
  const selectedFromSearchRef = useRef<string | null>(null);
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
    const sequence = ++lookupSequence.current;
    let cancelled = false;
    const id = employeeId.trim();
    if (selectedFromSearchRef.current && selectedFromSearchRef.current === id) {
      selectedFromSearchRef.current = null;
      setLookupPending(false);
      setLookupNotFound(false);
      setNameMatches([]);
      return;
    }
    setEmployee(null);
    setSelectedNonEmployee(null);
    setLookupPending(false);
    setLookupNotFound(false);
    setNameMatches([]);
    if (!isOpen || showRegisterNonEmp) return;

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

    if (/[a-zA-Z]/.test(id) && id.length >= 2) {
      setLookupPending(true);
      setLookupMessage('Searching employees & non-employees…');
      const timer = window.setTimeout(async () => {
        try {
          const [empList, nonEmpList] = await Promise.all([
            directoryApi.getStaffEmployees({ q: id, is_active: true, limit: 8 }),
            directoryApi.listRequesters({ requester_type: 'nonemployee', q: id, limit: 8 }),
          ]);
          if (cancelled || sequence !== lookupSequence.current) return;
          const combined: QuickIntakeNameMatch[] = [
            ...(Array.isArray(empList)
              ? empList.map((data): QuickIntakeNameMatch => ({ kind: 'employee', data }))
              : []),
            ...(Array.isArray(nonEmpList)
              ? nonEmpList.map((data): QuickIntakeNameMatch => ({ kind: 'nonemployee', data }))
              : []),
          ];
          setNameMatches(combined);
          if (combined.length > 0) {
            setLookupNotFound(false);
            setLookupMessage(`${combined.length} match${combined.length === 1 ? '' : 'es'} found. Select one below.`);
          } else {
            setLookupNotFound(true);
            setLookupMessage('No matching employee or non-employee found.');
          }
        } catch (err: unknown) {
          if (cancelled || sequence !== lookupSequence.current) return;
          setNameMatches([]);
          setLookupMessage(
            extractApiErrorMessage(err, 'Directory name search is unavailable. Please retry.')
          );
        } finally {
          if (!cancelled && sequence === lookupSequence.current) setLookupPending(false);
        }
      }, 250);
      return () => { cancelled = true; window.clearTimeout(timer); };
    }

    if (!/^[0-9]{1,50}$/.test(id)) {
      setLookupMessage(
        id
          ? 'Enter an employee ID (digits), NE-0001, or at least 2 letters to search by name.'
          : DEFAULT_LOOKUP_MESSAGE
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
  }, [employeeId, isOpen, retry, showRegisterNonEmp]);

  const changeEmployeeId = (value: string) => {
    ++lookupSequence.current;
    selectedFromSearchRef.current = null;
    setEmployee(null);
    setSelectedNonEmployee(null);
    setLookupNotFound(false);
    setNameMatches([]);
    setShowRegisterNonEmp(false);
    setError('');
    setEmployeeId(value);
  };

  const selectNameMatch = (match: QuickIntakeNameMatch) => {
    ++lookupSequence.current;
    setNameMatches([]);
    setLookupPending(false);
    setLookupNotFound(false);
    setShowRegisterNonEmp(false);
    setError('');
    if (match.kind === 'employee') {
      selectedFromSearchRef.current = match.data.employee_id;
      setSelectedNonEmployee(null);
      setEmployeeId(match.data.employee_id);
      setEmployee(match.data);
      setLookupMessage('Registered employee found. Company, terminal and department come from the directory.');
      return;
    }
    const nextRef = match.data.external_ref || match.data.full_name;
    selectedFromSearchRef.current = nextRef;
    setEmployee(null);
    setEmployeeId(nextRef);
    setSelectedNonEmployee(match.data);
    setLookupMessage('');
  };

  const clearRequester = () => {
    changeEmployeeId('');
    setLookupMessage(DEFAULT_LOOKUP_MESSAGE);
  };

  const reset = () => {
    changeEmployeeId('');
    setLookupMessage(DEFAULT_LOOKUP_MESSAGE);
    setNonEmpTicketLocationId('');
    setNonEmpTicketDeptId('');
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
      ++lookupSequence.current;
      const nextRef = created.external_ref || created.full_name;
      selectedFromSearchRef.current = nextRef;
      setEmployee(null);
      setEmployeeId(nextRef);
      setSelectedNonEmployee(created);
      setShowRegisterNonEmp(false);
      setNameMatches([]);
      setLookupNotFound(false);
      setLookupMessage('');
      setNewNonEmpName('');
      setNewNonEmpEmail('');
      setNewNonEmpRef('');
    } catch (err: unknown) {
      setError(extractApiErrorMessage(err, 'Failed to register non-employee requester.'));
    } finally {
      setIsRegisteringNonEmp(false);
    }
  };

  const canSubmit = Boolean(
    selectedNonEmployee ||
      (employee && employee.employee_id === employeeId.trim() && !lookupPending)
  );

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
        employeeId: !selectedNonEmployee && employee ? employee.employee_id : undefined,
        requesterId: selectedNonEmployee ? selectedNonEmployee.id : undefined,
        reporterEmployeeId: cleanReporterId || undefined,
        locationId:
          selectedNonEmployee &&
          nonEmpTicketLocationId &&
          nonEmpTicketLocationId !== selectedNonEmployee.location_id
            ? nonEmpTicketLocationId
            : undefined,
        departmentId:
          selectedNonEmployee &&
          nonEmpTicketDeptId &&
          nonEmpTicketDeptId !== selectedNonEmployee.department_id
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
    employeeId,
    changeEmployeeId,
    employee,
    lookupMessage,
    lookupPending,
    lookupNotFound,
    nameMatches,
    selectNameMatch,
    clearRequester,
    openRegisterNonEmployee: () => {
      ++lookupSequence.current;
      setNameMatches([]);
      setLookupPending(false);
      setShowRegisterNonEmp(true);
      setNewNonEmpRef('');
      setError('');
    },
    retryLookup: () => {
      setEmployee(null);
      setSelectedNonEmployee(null);
      setLookupNotFound(false);
      ++lookupSequence.current;
      setRetry((value) => value + 1);
    },
    selectedNonEmployee,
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
