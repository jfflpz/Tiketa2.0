import React, { useState } from 'react';
import { Edit2, Check, Pause, Play, Clock, X } from 'lucide-react';
import { useAppStore } from '../../../store/useAppStore';
import { ticketsApi, assetsApi, calendarApi, type AssetOut, type RiskLevel } from '../../../api/client';
import { canEditTicket } from '../../../store/slices/ticketOperationsSlice';
import type { Ticket, SupportMode, TicketStatus } from '../../../types/ticket';
import type { TeamMember } from '../../../types/team';
import { DiagnosedTaskSelector } from '../DiagnosedTaskSelector';
import { TicketChecklistSection } from '../checklist/TicketChecklistSection';
import { formatPersonNameLastFirst } from '../../../utils/nameFormat';
import { formatDurationHMS, formatMinutesHMS, formatStandardTime } from '../../../utils/timeFormat';
import { getManilaDateIso } from '../../../utils/manilaDate';
import { normalizeApiError } from '../../../utils/errorUtils';

export interface JobLogDrawerRecordFormProps {
  ticket: Ticket;
  notesDraft?: string;
  onNotesDraftChange?: (val: string) => void;
  isSavingNotes?: boolean;
  onSaveJobLog?: () => void;
  onUpdateMode?: (mode: SupportMode) => void;
  onDirtyChange?: (dirty: boolean) => void;
  isAdmin: boolean;
  itTeamMembers: TeamMember[];
  onAssignTicket: (ticketId: string, techName: string, techId: string) => void;
}

export const JobLogDrawerRecordForm: React.FC<JobLogDrawerRecordFormProps> = ({
  ticket,
  isAdmin,
  itTeamMembers,
  onAssignTicket,
  onUpdateMode,
  onDirtyChange,
}) => {
  const currentUser = useAppStore((state) => state.currentUser);
  const isOwner = canEditTicket(currentUser, ticket);
  const isSupervisorOrAdmin = currentUser?.role === 'admin' || currentUser?.role === 'supervisor';
  const canEditActiveTicket = isSupervisorOrAdmin || (isOwner && ticket.status !== 'CLSD');
  const canEditSchedule = isSupervisorOrAdmin;
  const canAddCoworker = isSupervisorOrAdmin || (isOwner && ticket.status !== 'CLSD');
  const canRemoveCoworker = isSupervisorOrAdmin;
  const serverDictionaries = useAppStore((state) => state.serverDictionaries);
  const fetchDictionaries = useAppStore((state) => state.fetchDictionaries);
  const addToast = useAppStore((state) => state.addToast);
  const updateTicketStatusApi = useAppStore((state) => state.updateTicketStatusApi);
  const pauseTicketWorkApi = useAppStore((state) => state.pauseTicketWorkApi);
  const resumeTicketWorkApi = useAppStore((state) => state.resumeTicketWorkApi);
  const updateTicketMode = useAppStore((state) => state.updateTicketMode);
  const reopenTicket = useAppStore((state) => state.reopenTicket);
  const confirmClosure = useAppStore((state) => state.confirmClosure);
  const fetchQueueApi = useAppStore((state) => state.fetchQueueApi);
  const fetchInspectedTicketApi = useAppStore((state) => state.fetchInspectedTicketApi);
  const rescheduleAssignmentApi = useAppStore((state) => state.rescheduleAssignmentApi);
  const rescheduleRequests = useAppStore((state) => state.rescheduleRequests);

  const [isTogglingPause, setIsTogglingPause] = useState(false);
  const [pauseError, setPauseError] = useState<string | null>(null);
  const [isSettingVisitDate, setIsSettingVisitDate] = useState(false);
  const [visitDateDraft, setVisitDateDraft] = useState(
    ticket.scheduledDate || getManilaDateIso(0)
  );
  const [visitReasonDraft, setVisitReasonDraft] = useState('');
  const [isSavingVisitDate, setIsSavingVisitDate] = useState(false);
  const [isMarkingVisited, setIsMarkingVisited] = useState(false);

  const isPrimaryOwner = Boolean(
    currentUser &&
      (ticket.assigned_tech_id === currentUser.id ||
        ticket.workedById === currentUser.id ||
        (ticket.workedBy && ticket.workedBy.toLowerCase() === currentUser.name.toLowerCase()))
  );
  const canRescheduleVisit = Boolean(
    (isPrimaryOwner || isSupervisorOrAdmin) &&
      (ticket.assigned_tech_id || ticket.workedById) &&
      ticket.status !== 'RESL' &&
      ticket.status !== 'CLSD'
  );
  const pendingReschedule = rescheduleRequests.find(
    (r) => r.ticket_id === ticket.id && r.status === 'pending'
  );

  const formatMinutes = (mins?: number) => formatMinutesHMS(mins);

  const handleTogglePause = async () => {
    if (isTogglingPause) return;
    setIsTogglingPause(true);
    setPauseError(null);
    try {
      const ok = ticket.isPaused
        ? await resumeTicketWorkApi(ticket.id)
        : await pauseTicketWorkApi(ticket.id);
      if (!ok) {
        setPauseError(
          ticket.isPaused
            ? 'Unable to resume labor timer. Please retry.'
            : 'Unable to pause labor timer. Please retry.'
        );
      }
    } finally {
      setIsTogglingPause(false);
    }
  };

  React.useEffect(() => {
    if (!serverDictionaries) {
      fetchDictionaries();
    }
  }, [serverDictionaries, fetchDictionaries]);

  const [isEditingInfo, setIsEditingInfo] = useState(false);
  const [editCompanyId, setEditCompanyId] = useState(
    ticket.companyId ||
      serverDictionaries?.companies.find(
        (c) => c.code === ticket.companyCode || c.name === ticket.company
      )?.id ||
      ''
  );
  const [editLocationId, setEditLocationId] = useState(ticket.locationId || '');
  const [editSiteLocation, setEditSiteLocation] = useState(ticket.siteLocation || '');
  const [editDepartmentId, setEditDepartmentId] = useState(ticket.departmentId || '');
  const [editRequestor, setEditRequestor] = useState(ticket.requestor === 'Unspecified' ? '' : ticket.requestor);
  const [editAssetId, setEditAssetId] = useState(ticket.assetId || '');
  const [editServiceCost, setEditServiceCost] = useState(
    ticket.serviceCost != null ? String(ticket.serviceCost) : ''
  );
  const [editResolvedRisk, setEditResolvedRisk] = useState<RiskLevel | ''>(
    ticket.riskSource === 'override' && ticket.resolvedRisk ? ticket.resolvedRisk : ''
  );
  const [editDescription, setEditDescription] = useState(ticket.description || '');
  const [editMode, setEditMode] = useState<SupportMode>(ticket.mode || 'SITE');
  const [editAssignedTechId, setEditAssignedTechId] = useState(
    ticket.assigned_tech_id || ticket.workedById || ''
  );
  const toTimeInputValue = (val?: string | null) => {
    const clean = (val || '').trim();
    return /^\d{2}:\d{2}:\d{2}/.test(clean) ? clean.slice(0, 8) : clean;
  };
  const splitSeconds = (totalSec: number) => {
    const clamped = Math.max(0, Math.round(totalSec));
    return {
      hours: String(Math.floor(clamped / 3600)),
      minutes: String(Math.floor((clamped % 3600) / 60)),
      seconds: String(clamped % 60),
    };
  };
  const initialActiveSeconds = Math.max(
    0,
    Math.round(
      ticket.activeLaborSeconds ??
        (ticket.activeMinutes != null
          ? ticket.activeMinutes * 60
          : (ticket.duration ?? 0) * 3600)
    )
  );
  const initialActiveParts = splitSeconds(initialActiveSeconds);

  const [isEditingTimes, setIsEditingTimes] = useState(false);
  const [isSavingTimes, setIsSavingTimes] = useState(false);
  const [isUpdatingCoworkers, setIsUpdatingCoworkers] = useState(false);
  const [hasManualActiveLaborEdit, setHasManualActiveLaborEdit] = useState(false);
  const [editDateStarted, setEditDateStarted] = useState(ticket.dateStarted || '');
  const [editTimeStarted, setEditTimeStarted] = useState(toTimeInputValue(ticket.timeStarted));
  const [editDateFinished, setEditDateFinished] = useState(ticket.dateFinished || '');
  const [editTimeFinished, setEditTimeFinished] = useState(toTimeInputValue(ticket.timeFinished));
  const [editActiveHours, setEditActiveHours] = useState(initialActiveParts.hours);
  const [editActiveMinutes, setEditActiveMinutes] = useState(initialActiveParts.minutes);
  const [editActiveSeconds, setEditActiveSeconds] = useState(initialActiveParts.seconds);
  const [companyAssets, setCompanyAssets] = useState<AssetOut[]>([]);
  const [isSavingInfo, setIsSavingInfo] = useState(false);

  const [isEditingDiagnosis, setIsEditingDiagnosis] = useState(false);
  const [editDiagnosis, setEditDiagnosis] = useState(ticket.technicianDiagnosis || ticket.description || '');
  const [isSavingDiagnosis, setIsSavingDiagnosis] = useState(false);
  const [confirmSaveTarget, setConfirmSaveTarget] = useState<'info' | 'diagnosis' | 'times' | null>(null);
  const [confirmDiscardTarget, setConfirmDiscardTarget] = useState<'info' | 'diagnosis' | 'times' | null>(null);

  const initialCompanyId =
    ticket.companyId ||
    serverDictionaries?.companies.find(
      (c) => c.code === ticket.companyCode || c.name === ticket.company
    )?.id ||
    '';
  const initialRequestor = ticket.requestor === 'Unspecified' ? '' : ticket.requestor;
  const initialServiceCost = ticket.serviceCost != null ? String(ticket.serviceCost) : '';
  const initialOverrideRisk =
    ticket.riskSource === 'override' && ticket.resolvedRisk ? ticket.resolvedRisk : '';
  const initialDiagnosis = ticket.technicianDiagnosis || ticket.description || '';
  const initialAssignedTechId = ticket.assigned_tech_id || ticket.workedById || '';
  const initialTimeStarted = toTimeInputValue(ticket.timeStarted);
  const initialTimeFinished = toTimeInputValue(ticket.timeFinished);

  const todayManila = getManilaDateIso();

  const getScheduleValidation = (
    dStart: string,
    tStart: string,
    dFinish: string,
    tFinish: string
  ): { seconds: number | null; error: string | null } => {
    const padTime = (t: string) => (/^\d{2}:\d{2}$/.test(t) ? `${t}:00` : t);
    const nowMs = Date.now();
    const startChanged = dStart !== (ticket.dateStarted || '') || tStart !== initialTimeStarted;
    const finishChanged = Boolean(dFinish) && (dFinish !== (ticket.dateFinished || '') || tFinish !== initialTimeFinished);
    const effStart = toTimeInputValue(tStart) || '09:00:00';
    const startMs = dStart ? Date.parse(`${dStart}T${padTime(effStart)}+08:00`) : Number.NaN;

    if (startChanged && dStart) {
      if (dStart > todayManila) {
        return { seconds: null, error: 'Start date cannot be in the future.' };
      }
      if (!Number.isNaN(startMs) && startMs > nowMs) {
        return { seconds: null, error: 'Start date and time cannot be in the future.' };
      }
    }

    const effFinish = toTimeInputValue(tFinish) || effStart;
    const finishMs = dFinish ? Date.parse(`${dFinish}T${padTime(effFinish)}+08:00`) : Number.NaN;

    if (finishChanged && dFinish) {
      if (dFinish > todayManila) {
        return { seconds: null, error: 'Finish date cannot be in the future.' };
      }
      if (!Number.isNaN(finishMs) && finishMs > nowMs) {
        return { seconds: null, error: 'Finish date and time cannot be in the future.' };
      }
    }

    if (!dStart || !dFinish || Number.isNaN(startMs) || Number.isNaN(finishMs)) {
      return { seconds: null, error: null };
    }
    if (finishMs < startMs) {
      return {
        seconds: null,
        error: 'Finish date and time must not be before start date and time (check AM/PM).',
      };
    }
    return { seconds: Math.floor((finishMs - startMs) / 1000), error: null };
  };

  const { seconds: computedScheduleSeconds, error: timeRangeError } = getScheduleValidation(
    editDateStarted,
    editTimeStarted,
    editDateFinished,
    editTimeFinished
  );

  const handleScheduleFieldChange = (
    field: 'dateStarted' | 'timeStarted' | 'dateFinished' | 'timeFinished',
    value: string
  ) => {
    const nextDateStart = field === 'dateStarted' ? value : editDateStarted;
    const nextTimeStart = field === 'timeStarted' ? value : editTimeStarted;
    const nextDateFinish = field === 'dateFinished' ? value : editDateFinished;
    const nextTimeFinish = field === 'timeFinished' ? value : editTimeFinished;
    if (field === 'dateStarted') setEditDateStarted(value);
    else if (field === 'timeStarted') setEditTimeStarted(value);
    else if (field === 'dateFinished') setEditDateFinished(value);
    else setEditTimeFinished(value);

    const { seconds: nextSec } = getScheduleValidation(
      nextDateStart,
      nextTimeStart,
      nextDateFinish,
      nextTimeFinish
    );
    if (nextSec !== null) {
      const parts = splitSeconds(nextSec);
      setEditActiveHours(parts.hours);
      setEditActiveMinutes(parts.minutes);
      setEditActiveSeconds(parts.seconds);
      setHasManualActiveLaborEdit(false);
    }
  };

  const editedActiveSeconds =
    Math.max(0, Math.floor(Number(editActiveHours) || 0)) * 3600 +
    Math.max(0, Math.floor(Number(editActiveMinutes) || 0)) * 60 +
    Math.max(0, Math.floor(Number(editActiveSeconds) || 0));
  const activeLaborDirty = editedActiveSeconds !== initialActiveSeconds;

  const isScheduleDirty =
    editDateStarted !== (ticket.dateStarted || '') ||
    editTimeStarted !== initialTimeStarted ||
    editDateFinished !== (ticket.dateFinished || '') ||
    editTimeFinished !== initialTimeFinished ||
    (hasManualActiveLaborEdit && activeLaborDirty);

  const effElapsedSeconds =
    computedScheduleSeconds ??
    (ticket.elapsedMinutes != null ? Math.round(ticket.elapsedMinutes * 60) : null);

  const scheduleRangeError =
    timeRangeError ??
    ((hasManualActiveLaborEdit || isScheduleDirty) &&
    effElapsedSeconds !== null &&
    editedActiveSeconds > effElapsedSeconds
      ? 'Active labor duration cannot exceed total elapsed time.'
      : null);

  const isInfoDirty =
    isEditingInfo &&
    (editCompanyId !== initialCompanyId ||
      editLocationId !== (ticket.locationId || '') ||
      editSiteLocation !== (ticket.siteLocation || '') ||
      editDepartmentId !== (ticket.departmentId || '') ||
      editRequestor !== initialRequestor ||
      editAssetId !== (ticket.assetId || '') ||
      editServiceCost !== initialServiceCost ||
      editResolvedRisk !== initialOverrideRisk ||
      editDescription !== (ticket.description || '') ||
      editMode !== (ticket.mode || 'SITE') ||
      editAssignedTechId !== initialAssignedTechId ||
      isScheduleDirty);

  const isTimesDirty = isEditingTimes && isScheduleDirty;
  const isDiagnosisDirty = isEditingDiagnosis && editDiagnosis !== initialDiagnosis;

  const resetTimeDrafts = () => {
    setEditDateStarted(ticket.dateStarted || '');
    setEditTimeStarted(initialTimeStarted);
    setEditDateFinished(ticket.dateFinished || '');
    setEditTimeFinished(initialTimeFinished);
    setEditActiveHours(initialActiveParts.hours);
    setEditActiveMinutes(initialActiveParts.minutes);
    setEditActiveSeconds(initialActiveParts.seconds);
    setHasManualActiveLaborEdit(false);
  };

  React.useEffect(() => {
    onDirtyChange?.(isInfoDirty || isDiagnosisDirty || isTimesDirty);
  }, [isInfoDirty, isDiagnosisDirty, isTimesDirty, onDirtyChange]);

  const prevTicketIdRef = React.useRef<string>(ticket.id);
  React.useEffect(() => {
    const ticketChanged = prevTicketIdRef.current !== ticket.id;
    prevTicketIdRef.current = ticket.id;

    // Background queue/focus polls refresh `ticket` object references every 15s;
    // only clear edit mode on ticket switch so active user input is never closed mid-edit.
    if (ticketChanged) {
      setIsEditingInfo(false);
      setIsEditingTimes(false);
      setIsEditingDiagnosis(false);
      setConfirmSaveTarget(null);
      setConfirmDiscardTarget(null);
      setHasManualActiveLaborEdit(false);
    }

    if (ticketChanged || !isEditingInfo) {
      setEditCompanyId(
        ticket.companyId ||
          serverDictionaries?.companies.find(
            (c) => c.code === ticket.companyCode || c.name === ticket.company
          )?.id ||
          ''
      );
      setEditLocationId(ticket.locationId || '');
      setEditSiteLocation(ticket.siteLocation || '');
      setEditDepartmentId(ticket.departmentId || '');
      setEditRequestor(ticket.requestor === 'Unspecified' ? '' : ticket.requestor);
      setEditAssetId(ticket.assetId || '');
      setEditServiceCost(ticket.serviceCost != null ? String(ticket.serviceCost) : '');
      setEditResolvedRisk(
        ticket.riskSource === 'override' && ticket.resolvedRisk ? ticket.resolvedRisk : ''
      );
      setEditDescription(ticket.description || '');
      setEditMode(ticket.mode || 'SITE');
      setEditAssignedTechId(ticket.assigned_tech_id || ticket.workedById || '');
    }

    if (ticketChanged || (!isEditingInfo && !isEditingTimes)) {
      setEditDateStarted(ticket.dateStarted || '');
      setEditTimeStarted(toTimeInputValue(ticket.timeStarted));
      setEditDateFinished(ticket.dateFinished || '');
      setEditTimeFinished(toTimeInputValue(ticket.timeFinished));
      const resetParts = splitSeconds(
        Math.max(
          0,
          Math.round(
            ticket.activeLaborSeconds ??
              (ticket.activeMinutes != null
                ? ticket.activeMinutes * 60
                : (ticket.duration ?? 0) * 3600)
          )
        )
      );
      setEditActiveHours(resetParts.hours);
      setEditActiveMinutes(resetParts.minutes);
      setEditActiveSeconds(resetParts.seconds);
      setHasManualActiveLaborEdit(false);
    }

    if (ticketChanged || !isEditingDiagnosis) {
      setEditDiagnosis(ticket.technicianDiagnosis || ticket.description || '');
    }
  }, [ticket, serverDictionaries, isEditingInfo, isEditingTimes, isEditingDiagnosis]);

  React.useEffect(() => {
    const cid = editCompanyId || ticket.companyId;
    if (!cid || (!isEditingInfo && !ticket.assetId)) return;
    let cancelled = false;
    assetsApi
      .list({ company_id: cid, limit: 100 })
      .then((rows) => {
        if (!cancelled) setCompanyAssets(rows);
      })
      .catch(() => {
        if (!cancelled) setCompanyAssets([]);
      });
    return () => {
      cancelled = true;
    };
  }, [editCompanyId, ticket.companyId, ticket.assetId, isEditingInfo]);

  const buildSchedulePayload = () => {
    const normalizeTimeVal = (val: string) => {
      const clean = val.trim();
      return /^\d{2}:\d{2}$/.test(clean) ? `${clean}:00` : clean;
    };
    return {
      ...(editDateStarted && editDateStarted !== (ticket.dateStarted || '')
        ? { date_started: editDateStarted }
        : {}),
      ...(editTimeStarted && editTimeStarted !== initialTimeStarted
        ? { time_started: normalizeTimeVal(editTimeStarted) }
        : {}),
      ...(editDateFinished && editDateFinished !== (ticket.dateFinished || '')
        ? { date_finished: editDateFinished }
        : {}),
      ...(editTimeFinished && editTimeFinished !== initialTimeFinished
        ? { time_finished: normalizeTimeVal(editTimeFinished) }
        : {}),
      ...(hasManualActiveLaborEdit && activeLaborDirty
        ? { active_labor_seconds: editedActiveSeconds }
        : {}),
    };
  };

  const handleSaveInfo = async () => {
    setIsSavingInfo(true);
    try {
      const initialOverride =
        ticket.riskSource === 'override' && ticket.resolvedRisk ? ticket.resolvedRisk : '';
      const riskChanged =
        currentUser?.role !== 'intern' && editResolvedRisk !== initialOverride;
      await ticketsApi.updateServiceRecord(ticket.id, {
        company_id: editCompanyId || undefined,
        location_id: editLocationId || undefined,
        department_id: editDepartmentId || undefined,
        site_location: editSiteLocation.trim() || null,
        requester_name: formatPersonNameLastFirst(editRequestor) || 'Unspecified',
        asset_id: editAssetId || null,
        service_cost: editServiceCost.trim() ? Number(editServiceCost) : null,
        ...(editDescription !== (ticket.description || '')
          ? { description: editDescription.trim() }
          : {}),
        ...(editMode !== (ticket.mode || 'SITE') ? { mode: editMode } : {}),
        ...(isSupervisorOrAdmin && editAssignedTechId && editAssignedTechId !== initialAssignedTechId
          ? { assigned_tech_id: editAssignedTechId }
          : {}),
        ...(canEditSchedule ? buildSchedulePayload() : {}),
        ...(riskChanged
          ? { resolved_risk: editResolvedRisk ? editResolvedRisk : null }
          : {}),
      });
      addToast('Record Updated', 'Terminal and requestor details updated successfully', 'success');
      setIsEditingInfo(false);
      await Promise.all([fetchQueueApi(), fetchInspectedTicketApi(ticket.id)]);
    } catch (err) {
      addToast('Update Failed', normalizeApiError(err, 'Failed to save record info'), 'warning');
    } finally {
      setIsSavingInfo(false);
    }
  };

  const handleSaveTimes = async () => {
    const payload = buildSchedulePayload();
    if (Object.keys(payload).length === 0) {
      setIsEditingTimes(false);
      return;
    }
    setIsSavingTimes(true);
    try {
      await ticketsApi.updateServiceRecord(ticket.id, payload);
      addToast('Record Updated', 'Timestamps and active labor duration updated successfully', 'success');
      setIsEditingTimes(false);
      await Promise.all([fetchQueueApi(), fetchInspectedTicketApi(ticket.id)]);
    } catch (err) {
      addToast('Update Failed', normalizeApiError(err, 'Failed to update timestamps'), 'warning');
    } finally {
      setIsSavingTimes(false);
    }
  };

  const primaryTechId = ticket.assigned_tech_id || ticket.workedById || '';
  const secondaryCollaboratorIds = (ticket.collaborator_ids ?? []).filter(
    (id) => id && id !== primaryTechId
  );

  const handleUpdateCoworkers = async (nextSecondaryIds: string[]) => {
    setIsUpdatingCoworkers(true);
    try {
      await ticketsApi.updateServiceRecord(ticket.id, {
        collaborator_ids: nextSecondaryIds,
      });
      addToast('Co-Workers Updated', 'Ticket collaborators updated successfully', 'success');
      await Promise.all([fetchQueueApi(), fetchInspectedTicketApi(ticket.id)]);
    } catch (err) {
      addToast('Update Failed', normalizeApiError(err, 'Failed to update co-workers'), 'warning');
    } finally {
      setIsUpdatingCoworkers(false);
    }
  };

  const handleSaveDiagnosis = async () => {
    setIsSavingDiagnosis(true);
    try {
      await ticketsApi.updateServiceRecord(ticket.id, {
        diagnosis: editDiagnosis.trim() || undefined,
      });
      addToast('Record Updated', 'Diagnosis & resolution updated successfully', 'success');
      setIsEditingDiagnosis(false);
      await Promise.all([fetchQueueApi(), fetchInspectedTicketApi(ticket.id)]);
    } catch (err) {
      addToast('Update Failed', normalizeApiError(err, 'Failed to update diagnosis'), 'warning');
    } finally {
      setIsSavingDiagnosis(false);
    }
  };

  const issueFields = [
    { no: '05', label: 'Task Category', value: `${ticket.task} (${ticket.taskCode})` },
    {
      no: '02',
      label: 'Support Mode',
      value:
        ticket.mode === 'SITE'
          ? 'SITE (On-Site Terminal Repair)'
          : 'REM (Remote Support)',
    },
    { no: '13', label: 'Status', value: ticket.status },
    { no: '15', label: 'Worked By', value: ticket.workedBy ?? 'Unassigned (General Pool)' },
    { no: '06', label: 'Diagnosis & Resolution', value: ticket.technicianDiagnosis || ticket.description },
  ];

  const timeFields = [
    { no: '07', label: 'Month', value: ticket.month },
    { no: '08', label: 'Date Started', value: ticket.dateStarted },
    { no: '09', label: 'Time Started', value: formatStandardTime(ticket.timeStarted) },
    { no: '12', label: 'Date Finished', value: ticket.dateFinished ?? '—' },
    {
      no: '10',
      label: 'Time Finished',
      value: ticket.timeFinished ? formatStandardTime(ticket.timeFinished) : '— (Active)',
    },
    {
      no: '11',
      label: 'Repair Duration',
      value:
        ticket.duration !== undefined
          ? formatDurationHMS(ticket.duration)
          : '— (Computed on Resolution)',
    },
  ];

  return (
    <div className="space-y-4">
      {/* Original Employee Report & Context */}
      <div className="bg-canvas border border-line rounded-2xl p-4 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-ink">Original Employee Report & Context</span>
          <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-zinc-100 text-zinc-500">Intake Description</span>
        </div>
        <p className="text-xs text-ink leading-relaxed bg-surface p-3 rounded-xl border border-line font-medium">
          {ticket.description || 'No description provided by requestor.'}
        </p>
      </div>

      {/* Persistent SOP Checklist & Saved Repair Guides */}
      <TicketChecklistSection
        ticketId={ticket.id}
        ticketStatus={isOwner ? ticket.status : ('CLSD' as TicketStatus)}
        ticketTaskCode={ticket.taskCode}
        assignedTechId={ticket.workedById ?? ticket.assigned_tech_id ?? null}
      />

      {/* Grouped 15-Column Job Log Record */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold uppercase tracking-wider text-ink-subtle">
            15-Column Job Log Record
          </span>
          <span className="text-[11px] font-mono text-ink-faint">
            Standardized Format
          </span>
        </div>

          {/* Group 1: Organization & Requestor (Read-Only Intake Audit Record Across All Roles) */}
          <div className="bg-canvas border border-line rounded-2xl divide-y divide-line relative z-20 overflow-visible">
            <div className="px-3.5 py-2 bg-zinc-100/70 dark:bg-zinc-800/70 text-[11px] font-bold text-ink-subtle uppercase tracking-wider flex items-center
            justify-between">
              <span>1. Terminal &amp; Requestor Info</span>
              {canEditActiveTicket && (!isEditingInfo ? (
                <button
                  type="button"
                  onClick={() => setIsEditingInfo(true)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-orange-600 hover:text-orange-700 transition-colors
                  press-fx"
                >
                  <Edit2 className="w-3 h-3" />
                  <span>Edit Record</span>
                </button>
              ) : (
                <div className="flex items-center gap-2 flex-wrap justify-end">
                  {confirmDiscardTarget === 'info' ? (
                    <>
                      <span className="text-[11px] font-semibold text-amber-700">Discard edits?</span>
                      <button
                        type="button"
                        onClick={() => {
                          setEditCompanyId(initialCompanyId);
                          setEditLocationId(ticket.locationId || '');
                          setEditSiteLocation(ticket.siteLocation || '');
                          setEditDepartmentId(ticket.departmentId || '');
                          setEditRequestor(initialRequestor);
                          setEditAssetId(ticket.assetId || '');
                          setEditServiceCost(initialServiceCost);
                          setEditResolvedRisk(initialOverrideRisk);
                          setEditDescription(ticket.description || '');
                          setEditMode(ticket.mode || 'SITE');
                          setEditAssignedTechId(initialAssignedTechId);
                          resetTimeDrafts();
                          setConfirmDiscardTarget(null);
                          setIsEditingInfo(false);
                        }}
                        className="px-2 py-0.5 rounded-lg bg-rose-600 text-white text-[11px] font-semibold"
                      >
                        Discard
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDiscardTarget(null)}
                        className="px-2 py-0.5 rounded-lg text-[11px] font-semibold text-zinc-600 hover:text-zinc-800"
                      >
                        Keep Editing
                      </button>
                    </>
                  ) : confirmSaveTarget === 'info' ? (
                    <>
                      <span className="text-[11px] font-semibold text-orange-700">Save changes?</span>
                      <button
                        type="button"
                        disabled={isSavingInfo}
                        onClick={() => {
                          setConfirmSaveTarget(null);
                          void handleSaveInfo();
                        }}
                        className="px-2.5 py-0.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-[11px] font-semibold"
                      >
                        {isSavingInfo ? 'Saving...' : 'Confirm Save'}
                      </button>
                      <button
                        type="button"
                        disabled={isSavingInfo}
                        onClick={() => setConfirmSaveTarget(null)}
                        className="px-2 py-0.5 rounded-lg text-[11px] font-semibold text-zinc-600 hover:text-zinc-800"
                      >
                        Back
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={isSavingInfo}
                        onClick={() => {
                          if (isInfoDirty) {
                            setConfirmDiscardTarget('info');
                          } else {
                            setIsEditingInfo(false);
                          }
                        }}
                        className="px-2 py-0.5 rounded-lg text-[11px] font-semibold text-zinc-500 hover:text-zinc-700"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={isSavingInfo || (isScheduleDirty && Boolean(scheduleRangeError))}
                        onClick={() => {
                          if (isInfoDirty) {
                            setConfirmSaveTarget('info');
                          } else {
                            setIsEditingInfo(false);
                          }
                        }}
                        className="px-2.5 py-0.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-[11px] font-semibold shadow-xs press-fx
                        inline-flex items-center gap-1 disabled:opacity-50"
                      >
                        <Check className="w-3 h-3" />
                        <span>{isSavingInfo ? 'Saving...' : 'Save'}</span>
                      </button>
                    </>
                  )}
                </div>
              ))}
            </div>

            {/* Company */}
            <div className="px-3.5 py-2 flex items-center justify-between gap-4 text-xs">
              <span className="text-ink-subtle font-medium">Company</span>
              {!isEditingInfo ? (
                <span className="font-semibold text-ink text-right">
                  {ticket.company} ({ticket.companyCode})
                </span>
              ) : (
                <select
                  value={editCompanyId}
                  onChange={(e) => setEditCompanyId(e.target.value)}
                  className="px-2 py-1 bg-surface border border-line rounded-lg text-xs font-semibold text-ink focus:border-orange-500
                  focus:outline-none"
                >
                  <option value="" disabled>Select Company...</option>
                  {serverDictionaries?.companies.map((comp) => (
                    <option key={comp.id} value={comp.id}>
                      {comp.name} ({comp.code})
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Location Hub */}
            <div className="px-3.5 py-2 flex items-center justify-between gap-4 text-xs">
              <span className="text-ink-subtle font-medium">Location Hub</span>
              {!isEditingInfo ? (
                <span
                  className={`font-semibold text-right ${
                    ticket.locationCode === 'TBD' ? 'text-amber-600 font-bold' : 'text-ink'
                  }`}
                >
                  {ticket.location} ({ticket.locationCode})
                </span>
              ) : (
                <select
                  value={editLocationId}
                  onChange={(e) => setEditLocationId(e.target.value)}
                  className="px-2 py-1 bg-surface border border-line rounded-lg text-xs font-semibold text-ink focus:border-orange-500
                  focus:outline-none"
                >
                  <option value="" disabled>Select Location...</option>
                  {serverDictionaries?.locations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.name} ({loc.code})
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Specific Site / Area */}
            <div className="px-3.5 py-2 flex items-center justify-between gap-4 text-xs">
              <span className="text-ink-subtle font-medium">Specific Site / Area</span>
              {!isEditingInfo ? (
                <span className="font-semibold text-ink text-right">
                  {ticket.siteLocation || '—'}
                </span>
              ) : (
                <input
                  type="text"
                  maxLength={150}
                  aria-label="Specific Site / Area"
                  placeholder="e.g. Window 2 / Booth 4"
                  value={editSiteLocation}
                  onChange={(e) => setEditSiteLocation(e.target.value)}
                  className="px-2.5 py-1 bg-surface border border-line rounded-lg text-xs font-semibold text-ink focus:border-orange-500 focus:outline-none w-48 text-right"
                />
              )}
            </div>

            {/* Department */}
            <div className="px-3.5 py-2 flex items-center justify-between gap-4 text-xs">
              <span className="text-ink-subtle font-medium">Department</span>
              {!isEditingInfo ? (
                <span className="font-semibold text-ink text-right">{ticket.department} ({ticket.departmentCode})</span>
              ) : (
                <select
                  value={editDepartmentId}
                  onChange={(e) => setEditDepartmentId(e.target.value)}
                  className="px-2 py-1 bg-surface border border-line rounded-lg text-xs font-semibold text-ink focus:border-orange-500
                  focus:outline-none"
                >
                  <option value="" disabled>Select Department...</option>
                  {serverDictionaries?.departments.map((dept) => (
                    <option key={dept.id} value={dept.id}>
                      {dept.name} ({dept.code})
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Requestor */}
            <div className="px-3.5 py-2 flex items-center justify-between gap-4 text-xs">
              <span className="text-ink-subtle font-medium">Requestor</span>
              {!isEditingInfo ? (
                <span className="font-semibold text-ink text-right">
                  {ticket.employeeId ? `${ticket.requestor} [${ticket.employeeId}]` : ticket.requestor}
                </span>
              ) : (
                <input
                  type="text"
                  placeholder="Bautista, Elena R."
                  value={editRequestor}
                  onChange={(e) => setEditRequestor(e.target.value)}
                  onBlur={() => setEditRequestor((prev) => formatPersonNameLastFirst(prev))}
                  className="px-2.5 py-1 bg-surface border border-line rounded-lg text-xs font-semibold text-ink focus:border-orange-500
                  focus:outline-none w-48 text-right"
                />
              )}
            </div>

            {/* Linked Asset */}
            <div className="px-3.5 py-2 flex items-center justify-between gap-4 text-xs">
              <span className="text-ink-subtle font-medium">Linked Asset</span>
              {!isEditingInfo ? (
                <span className="font-semibold text-ink text-right font-mono">
                  {(() => {
                    if (!ticket.assetId) return 'None';
                    const match = companyAssets.find((a) => a.id === ticket.assetId);
                    return match ? `${match.asset_tag} (${match.name})` : ticket.assetId;
                  })()}
                </span>
              ) : (
                <select
                  aria-label="Linked Asset"
                  value={editAssetId}
                  onChange={(e) => setEditAssetId(e.target.value)}
                  className="px-2 py-1 bg-surface border border-line rounded-lg text-xs font-semibold text-ink focus:border-orange-500 focus:outline-none max-w-[220px]"
                >
                  <option value="">None</option>
                  {companyAssets.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.asset_tag} — {a.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Service Cost */}
            <div className="px-3.5 py-2 flex items-center justify-between gap-4 text-xs">
              <span className="text-ink-subtle font-medium">Service Cost (PHP)</span>
              {!isEditingInfo ? (
                <span className="font-semibold text-ink text-right font-mono">
                  {ticket.serviceCost != null ? `PHP ${ticket.serviceCost.toFixed(2)}` : '—'}
                </span>
              ) : (
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="0.00"
                  aria-label="Service Cost (PHP)"
                  value={editServiceCost}
                  onChange={(e) => setEditServiceCost(e.target.value)}
                  className="px-2.5 py-1 bg-surface border border-line rounded-lg text-xs font-semibold text-ink focus:border-orange-500 focus:outline-none w-32 text-right font-mono"
                />
              )}
            </div>

            {/* Resolved Risk & Override */}
            <div className="px-3.5 py-2 flex items-center justify-between gap-4 text-xs">
              <span className="text-ink-subtle font-medium">Resolved Risk</span>
              {!isEditingInfo || currentUser?.role === 'intern' ? (
                <span className="font-semibold text-ink text-right">
                  {ticket.resolvedRisk || ticket.priority}
                  {ticket.riskSource && (
                    <span className="ml-1.5 text-[10px] font-mono text-ink-subtle">
                      ({ticket.riskSource})
                    </span>
                  )}
                </span>
              ) : (
                <select
                  aria-label="Risk Override"
                  value={editResolvedRisk}
                  onChange={(e) => setEditResolvedRisk(e.target.value as RiskLevel | '')}
                  className="px-2 py-1 bg-surface border border-line rounded-lg text-xs font-semibold text-ink focus:border-orange-500 focus:outline-none"
                >
                  <option value="">Use Category Default</option>
                  <option value="Low">Low (Override)</option>
                  <option value="Medium">Medium (Override)</option>
                  <option value="High">High (Override)</option>
                  <option value="Critical">Critical (Override)</option>
                </select>
              )}
            </div>

            {isEditingInfo && (
              <>
                <div className="px-3.5 py-2 flex items-center justify-between gap-4 text-xs">
                  <span className="text-ink-subtle font-medium">Support Mode</span>
                  <select
                    aria-label="Edit Support Mode"
                    value={editMode}
                    onChange={(e) => setEditMode(e.target.value as SupportMode)}
                    className="px-2 py-1 bg-surface border border-line rounded-lg text-xs font-semibold text-ink focus:border-orange-500 focus:outline-none"
                  >
                    <option value="SITE">SITE (On-Site)</option>
                    <option value="REM">REM (Remote)</option>
                  </select>
                </div>

                {isSupervisorOrAdmin && (
                  <div className="px-3.5 py-2 flex items-center justify-between gap-4 text-xs">
                    <span className="text-ink-subtle font-medium">Worked By</span>
                    <select
                      aria-label="Edit Worked By"
                      value={editAssignedTechId}
                      onChange={(e) => setEditAssignedTechId(e.target.value)}
                      className="px-2 py-1 bg-surface border border-line rounded-lg text-xs font-semibold text-ink focus:border-orange-500 focus:outline-none"
                    >
                      <option value="" disabled>Select Technician...</option>
                      {itTeamMembers
                        .filter((m) => m.is_active !== false)
                        .map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                    </select>
                  </div>
                )}

                <div className="px-3.5 py-2 flex flex-col gap-1.5 text-xs">
                  <span className="text-ink-subtle font-medium">Intake Description</span>
                  <textarea
                    rows={2}
                    maxLength={20000}
                    aria-label="Edit Intake Description"
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                    placeholder="Optional work or symptom details..."
                    className="w-full px-2.5 py-1.5 bg-surface border border-line rounded-lg text-xs font-medium text-ink focus:border-orange-500 focus:outline-none"
                  />
                </div>
              </>
            )}
          </div>

        {/* Group 2: Issue & Assignment */}
        <div className="bg-canvas border border-line rounded-2xl divide-y divide-line relative z-30 overflow-visible">
          <div className="px-3.5 py-2 bg-zinc-100/70 dark:bg-zinc-800/70 text-[11px] font-bold text-ink-subtle uppercase tracking-wider">
            2. Task, Mode &amp; Assignment
          </div>
          {issueFields.map((f) => (
            <div
              key={f.no}
              className="px-3.5 py-2 flex items-center justify-between gap-4 text-xs"
            >
              <span className="text-ink-subtle font-medium shrink-0">
                {f.label}
              </span>
              {f.no === '05' ? (
                <div className="w-60">
                  <DiagnosedTaskSelector
                    ticketId={ticket.id}
                    currentTaskCode={ticket.taskCode}
                    currentTaskName={ticket.task}
                    compact
                    disabled={!canEditActiveTicket}
                    align="right"
                  />
                </div>
              ) : f.no === '02' ? (
                /* Support Mode (Col #02) */
                canEditActiveTicket ? (
                  <select
                    value={ticket.mode || 'SITE'}
                    onChange={(e) => {
                      const m = e.target.value as SupportMode;
                      if (onUpdateMode) onUpdateMode(m);
                      else updateTicketMode(ticket.id, m);
                    }}
                    className="px-2.5 py-1 bg-surface border border-line rounded-lg text-xs font-semibold text-ink focus:border-orange-500
                    focus:outline-none"
                  >
                    <option value="SITE">SITE (On-Site Terminal Repair)</option>
                    <option value="REM">REM (Remote Support)</option>
                  </select>
                ) : (
                  <span className="font-semibold text-ink text-right max-w-[65%]">
                    {f.value}
                  </span>
                )
              ) : f.no === '13' ? (
                /* Status (Col #13) */
                canEditActiveTicket ? (
                  <select
                    value={ticket.status}
                    onChange={async (e) => {
                      const nextStatus = e.target.value as TicketStatus;
                      if (nextStatus === ticket.status) return;
                      if (nextStatus === 'PROG' && (ticket.status === 'RESL' || ticket.status === 'CLSD')) {
                        await reopenTicket(ticket.id);
                      } else if (nextStatus === 'CLSD' && ticket.status === 'RESL') {
                        await confirmClosure(ticket.id);
                      } else {
                        await updateTicketStatusApi(ticket.id, nextStatus);
                      }
                    }}
                    className="px-2.5 py-1 bg-surface border border-line rounded-lg text-xs font-semibold text-ink focus:border-orange-500
                    focus:outline-none"
                  >
                    <option value="OPEN">OPEN (Pending Intake)</option>
                    <option value="PROG">PROG (In Progress)</option>
                    <option value="RESL">RESL (Resolved)</option>
                    <option value="CLSD">CLSD (Closed)</option>
                  </select>
                ) : (
                  <span className="font-semibold text-ink text-right max-w-[65%]">
                    {f.value}
                  </span>
                )
              ) : f.no === '15' && (isAdmin || isSupervisorOrAdmin) && ticket.status !== 'RESL' && ticket.status !== 'CLSD' ? (
                /* Worked By / Assignment (Col #15) */
                <select
                  value={ticket.assigned_tech_id || ticket.workedById || ''}
                  onChange={(e) => {
                    const tech = itTeamMembers.find((m) => m.id === e.target.value);
                    if (tech) onAssignTicket(ticket.id, tech.name, tech.id);
                  }}
                  className="px-2.5 py-1 bg-surface border border-line rounded-lg text-xs font-semibold text-ink focus:border-orange-500
                  focus:outline-none"
                >
                  <option value="" disabled>Reassign / Assign Tech...</option>
                  {itTeamMembers
                    .filter((m) => (m.systemRole === 'it' || m.systemRole === 'intern' || m.systemRole === 'admin') && m.is_active !== false)
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({m.systemRole === 'admin' ? 'Admin' : m.primaryLocation.split(' ')[0]})
                      </option>
                    ))}
                </select>
              ) : f.no === '15' ? (
                <span className="font-semibold text-ink leading-snug">
                  {ticket.workedBy ?? 'Unassigned (General Pool)'}
                </span>
              ) : f.no === '06' ? (
                !isEditingDiagnosis ? (
                  <div className="flex items-center justify-end gap-2 max-w-[70%] text-right">
                    <span className="font-semibold text-ink leading-snug">
                      {ticket.technicianDiagnosis || ticket.description || '—'}
                    </span>
                    {canEditActiveTicket && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditDiagnosis(ticket.technicianDiagnosis || ticket.description || '');
                          setIsEditingDiagnosis(true);
                        }}
                        className="p-1 rounded text-zinc-400 hover:text-orange-600 hover:bg-orange-50 transition-colors shrink-0"
                        title="Edit diagnosis & resolution"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-col items-end gap-1.5 w-full max-w-[75%]">
                    <textarea
                      value={editDiagnosis}
                      onChange={(e) => setEditDiagnosis(e.target.value)}
                      rows={2}
                      className="w-full px-2.5 py-1.5 bg-surface border border-line rounded-lg text-xs font-medium text-ink focus:border-orange-500 focus:outline-none
                      leading-relaxed"
                      placeholder="Enter technical diagnosis & resolution..."
                    />
                    <div className="flex items-center gap-1.5 flex-wrap justify-end">
                      {confirmDiscardTarget === 'diagnosis' ? (
                        <>
                          <span className="text-[11px] font-semibold text-amber-700">Discard edits?</span>
                          <button
                            type="button"
                            onClick={() => {
                              setEditDiagnosis(initialDiagnosis);
                              setConfirmDiscardTarget(null);
                              setIsEditingDiagnosis(false);
                            }}
                            className="px-2 py-0.5 rounded-lg bg-rose-600 text-white text-[11px] font-semibold"
                          >
                            Discard
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDiscardTarget(null)}
                            className="px-2 py-0.5 rounded-lg text-[11px] font-semibold text-zinc-600"
                          >
                            Keep Editing
                          </button>
                        </>
                      ) : confirmSaveTarget === 'diagnosis' ? (
                        <>
                          <span className="text-[11px] font-semibold text-orange-700">Save changes?</span>
                          <button
                            type="button"
                            disabled={isSavingDiagnosis}
                            onClick={() => {
                              setConfirmSaveTarget(null);
                              void handleSaveDiagnosis();
                            }}
                            className="px-2.5 py-0.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-[11px] font-semibold"
                          >
                            {isSavingDiagnosis ? 'Saving...' : 'Confirm Save'}
                          </button>
                          <button
                            type="button"
                            disabled={isSavingDiagnosis}
                            onClick={() => setConfirmSaveTarget(null)}
                            className="px-2 py-0.5 rounded-lg text-[11px] font-semibold text-zinc-600"
                          >
                            Back
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={isSavingDiagnosis}
                            onClick={() => {
                              if (isDiagnosisDirty) {
                                setConfirmDiscardTarget('diagnosis');
                              } else {
                                setIsEditingDiagnosis(false);
                              }
                            }}
                            className="px-2 py-0.5 rounded-lg text-[11px] font-semibold text-zinc-500 hover:text-zinc-700"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={isSavingDiagnosis}
                            onClick={() => {
                              if (isDiagnosisDirty) {
                                setConfirmSaveTarget('diagnosis');
                              } else {
                                setIsEditingDiagnosis(false);
                              }
                            }}
                            className="px-2.5 py-0.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-[11px] font-semibold shadow-xs press-fx inline-flex
                            items-center gap-1"
                          >
                            <Check className="w-3 h-3" />
                            <span>{isSavingDiagnosis ? 'Saving...' : 'Save'}</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                )
              ) : (
                <span className="font-semibold text-ink text-right max-w-[65%]">
                  {f.value}
                </span>
              )}
            </div>
          ))}
          {/* Co-Workers (Secondary Collaborators — Equal KPI Credit) */}
          <div className="px-3.5 py-2 flex items-start justify-between gap-4 text-xs">
            <span className="text-ink-subtle font-medium shrink-0 pt-0.5">
              Co-Workers
            </span>
            <div className="flex flex-col items-end gap-1.5 max-w-[70%]">
              {secondaryCollaboratorIds.length > 0 ? (
                <div className="flex flex-wrap items-center justify-end gap-1.5">
                  {secondaryCollaboratorIds.map((collabId) => {
                    const member = itTeamMembers.find((m) => m.id === collabId);
                    const label = member?.name || collabId.slice(0, 8);
                    return (
                      <span
                        key={collabId}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-orange-50 dark:bg-orange-500/15 text-orange-800 dark:text-orange-300 border border-orange-200 dark:border-orange-500/30 text-[11px] font-semibold"
                      >
                        <span>{label}</span>
                        {canRemoveCoworker && (
                          <button
                            type="button"
                            disabled={isUpdatingCoworkers}
                            onClick={() => {
                              void handleUpdateCoworkers(
                                secondaryCollaboratorIds.filter((id) => id !== collabId)
                              );
                            }}
                            aria-label={`Remove co-worker ${label}`}
                            className="p-0.5 rounded-full hover:bg-orange-200/70 dark:hover:bg-orange-500/30 text-orange-700 dark:text-orange-200 disabled:opacity-50"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </span>
                    );
                  })}
                </div>
              ) : (
                <span className="font-semibold text-ink-subtle">None</span>
              )}
              {canAddCoworker && (
                <select
                  aria-label="Add Co-Worker"
                  disabled={isUpdatingCoworkers}
                  value=""
                  onChange={(e) => {
                    const chosen = e.target.value;
                    if (!chosen) return;
                    void handleUpdateCoworkers([...secondaryCollaboratorIds, chosen]);
                  }}
                  className="px-2 py-1 bg-surface border border-line rounded-lg text-[11px] font-semibold text-ink focus:border-orange-500 focus:outline-none disabled:opacity-50"
                >
                  <option value="">+ Add Co-Worker...</option>
                  {itTeamMembers
                    .filter(
                      (m) =>
                        m.is_active !== false &&
                        m.id !== primaryTechId &&
                        !secondaryCollaboratorIds.includes(m.id) &&
                        (m.systemRole === 'it' ||
                          m.systemRole === 'intern' ||
                          m.systemRole === 'admin')
                    )
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                </select>
              )}
            </div>
          </div>

          <div className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
            <span className="text-ink-subtle font-medium shrink-0">Planned Visit Date</span>
            {isSettingVisitDate ? (
              <div className="flex items-center gap-1.5 flex-wrap justify-end">
                <input
                  type="date"
                  aria-label="Planned visit date"
                  min={getManilaDateIso(0)}
                  value={visitDateDraft}
                  onChange={(e) => setVisitDateDraft(e.target.value)}
                  className="px-2 py-1 bg-surface border border-line rounded-lg text-[11px] font-semibold text-ink focus:border-orange-500 focus:outline-none"
                />
                {ticket.scheduledDate && (
                  <input
                    type="text"
                    aria-label="Reschedule reason"
                    maxLength={250}
                    placeholder="Reason (optional)"
                    value={visitReasonDraft}
                    onChange={(e) => setVisitReasonDraft(e.target.value)}
                    className="px-2 py-1 bg-surface border border-line rounded-lg text-[11px] text-ink placeholder:text-ink-faint focus:border-orange-500 focus:outline-none w-36"
                  />
                )}
                <button
                  type="button"
                  disabled={
                    isSavingVisitDate ||
                    !visitDateDraft ||
                    (Boolean(ticket.scheduledDate) && visitDateDraft === ticket.scheduledDate)
                  }
                  onClick={async () => {
                    setIsSavingVisitDate(true);
                    try {
                      const ok = await rescheduleAssignmentApi(ticket.id, {
                        proposed_date: visitDateDraft,
                        reason: ticket.scheduledDate ? visitReasonDraft.trim() || null : null,
                      });
                      if (ok) {
                        setIsSettingVisitDate(false);
                        setVisitReasonDraft('');
                        await Promise.all([
                          fetchInspectedTicketApi(ticket.id),
                          fetchQueueApi(),
                        ]);
                      }
                    } finally {
                      setIsSavingVisitDate(false);
                    }
                  }}
                  className="px-2.5 py-1 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-[11px] font-bold disabled:opacity-50"
                >
                  {isSavingVisitDate ? 'Saving...' : ticket.scheduledDate ? 'Save' : 'Save'}
                </button>
                <button
                  type="button"
                  disabled={isSavingVisitDate}
                  onClick={() => {
                    setIsSettingVisitDate(false);
                    setVisitReasonDraft('');
                  }}
                  className="px-2 py-1 rounded-lg bg-surface border border-line text-[11px] text-ink-subtle hover:text-ink"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2 flex-wrap justify-end">
                <span className="font-mono font-bold text-ink">
                  {ticket.scheduledDate || 'Not scheduled yet'}
                </span>
                {ticket.visitCompletedAt && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-teal-100 text-teal-800 border border-teal-300 dark:bg-teal-950/60 dark:text-teal-200 dark:border-teal-700">
                    Site Visited
                  </span>
                )}
                {pendingReschedule && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300">
                    Pending → {pendingReschedule.proposed_date}
                  </span>
                )}
                {canRescheduleVisit && ticket.scheduledDate && !ticket.visitCompletedAt && (
                  <button
                    type="button"
                    disabled={isMarkingVisited}
                    onClick={async () => {
                      setIsMarkingVisited(true);
                      try {
                        await calendarApi.markVisitComplete(ticket.id);
                        addToast('Site Visited', `${ticket.ticketCode} marked as visited (repair can continue).`, 'success');
                        await Promise.all([
                          fetchInspectedTicketApi(ticket.id),
                          fetchQueueApi(),
                        ]);
                      } catch (err) {
                        addToast('Action Failed', normalizeApiError(err, 'Failed to mark site visit complete'), 'warning');
                      } finally {
                        setIsMarkingVisited(false);
                      }
                    }}
                    className="text-xs font-bold px-2 py-0.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white disabled:opacity-50"
                  >
                    {isMarkingVisited ? 'Saving...' : 'Mark Site Visited'}
                  </button>
                )}
                {canRescheduleVisit && (
                  <button
                    type="button"
                    onClick={() => {
                      setVisitDateDraft(ticket.scheduledDate || getManilaDateIso(0));
                      setVisitReasonDraft('');
                      setIsSettingVisitDate(true);
                    }}
                    className="text-xs font-bold text-orange-600 hover:text-orange-700 hover:underline"
                  >
                    {ticket.scheduledDate ? 'Reschedule' : 'Set Visit Date'}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
        {/* Group 3: Timestamps & Duration */}
        <div className="bg-canvas border border-line rounded-2xl divide-y divide-line overflow-hidden">
          <div className="px-3.5 py-2 bg-zinc-100/70 dark:bg-zinc-800/70 text-[11px] font-bold text-ink-subtle uppercase tracking-wider flex items-center justify-between gap-2 flex-wrap">
            <span>3. Timestamps &amp; Active Labor Duration</span>
            <div className="flex items-center gap-2 flex-wrap justify-end">
              {ticket.status === 'PROG' && (
                <>
                  <span
                    data-testid="labor-state-badge"
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      ticket.isPaused
                        ? 'bg-amber-100 text-amber-800 border border-amber-300'
                        : 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                    }`}
                  >
                    <Clock className="w-3 h-3" />
                    <span>{ticket.isPaused ? 'Paused' : 'Active'}</span>
                  </span>
                  {isOwner && (
                    <button
                      type="button"
                      disabled={isTogglingPause}
                      onClick={handleTogglePause}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold normal-case tracking-normal transition-colors press-fx disabled:opacity-50 ${
                        ticket.isPaused
                          ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                          : 'bg-amber-600 hover:bg-amber-700 text-white'
                      }`}
                    >
                      {ticket.isPaused ? (
                        <>
                          <Play className="w-3 h-3" />
                          <span>{isTogglingPause ? 'Resuming...' : 'Resume Work'}</span>
                        </>
                      ) : (
                        <>
                          <Pause className="w-3 h-3" />
                          <span>{isTogglingPause ? 'Pausing...' : 'Pause Work'}</span>
                        </>
                      )}
                    </button>
                  )}
                </>
              )}
              {canEditSchedule && !isEditingInfo && (!isEditingTimes ? (
                <button
                  type="button"
                  onClick={() => setIsEditingTimes(true)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold normal-case tracking-normal text-orange-600 hover:text-orange-700 transition-colors press-fx"
                >
                  <Edit2 className="w-3 h-3" />
                  <span>Edit Times</span>
                </button>
              ) : (
                <div className="flex items-center gap-2 flex-wrap justify-end normal-case tracking-normal">
                  {confirmDiscardTarget === 'times' ? (
                    <>
                      <span className="text-[11px] font-semibold text-amber-700">Discard edits?</span>
                      <button
                        type="button"
                        onClick={() => {
                          resetTimeDrafts();
                          setConfirmDiscardTarget(null);
                          setIsEditingTimes(false);
                        }}
                        className="px-2 py-0.5 rounded-lg bg-rose-600 text-white text-[11px] font-semibold"
                      >
                        Discard
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDiscardTarget(null)}
                        className="px-2 py-0.5 rounded-lg text-[11px] font-semibold text-zinc-600 hover:text-zinc-800"
                      >
                        Keep Editing
                      </button>
                    </>
                  ) : confirmSaveTarget === 'times' ? (
                    <>
                      <span className="text-[11px] font-semibold text-orange-700">Save changes?</span>
                      <button
                        type="button"
                        disabled={isSavingTimes}
                        onClick={() => {
                          setConfirmSaveTarget(null);
                          void handleSaveTimes();
                        }}
                        className="px-2.5 py-0.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-[11px] font-semibold"
                      >
                        {isSavingTimes ? 'Saving...' : 'Confirm Save'}
                      </button>
                      <button
                        type="button"
                        disabled={isSavingTimes}
                        onClick={() => setConfirmSaveTarget(null)}
                        className="px-2 py-0.5 rounded-lg text-[11px] font-semibold text-zinc-600 hover:text-zinc-800"
                      >
                        Back
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={isSavingTimes}
                        onClick={() => {
                          if (isTimesDirty) {
                            setConfirmDiscardTarget('times');
                          } else {
                            setIsEditingTimes(false);
                          }
                        }}
                        className="px-2 py-0.5 rounded-lg text-[11px] font-semibold text-zinc-500 hover:text-zinc-700"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={isSavingTimes || Boolean(scheduleRangeError)}
                        onClick={() => {
                          if (isTimesDirty) {
                            setConfirmSaveTarget('times');
                          } else {
                            setIsEditingTimes(false);
                          }
                        }}
                        className="px-2.5 py-0.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-[11px] font-semibold shadow-xs press-fx inline-flex items-center gap-1 disabled:opacity-50"
                      >
                        <Check className="w-3 h-3" />
                        <span>{isSavingTimes ? 'Saving...' : 'Save'}</span>
                      </button>
                    </>
                  )}
                </div>
              ))}
            </div>
          </div>
          {pauseError && (
            <div role="alert" className="px-3.5 py-2 bg-rose-50 text-rose-700 text-[11px] font-semibold">
              {pauseError}
            </div>
          )}
          {(isEditingTimes || (isEditingInfo && canEditSchedule && isScheduleDirty)) && scheduleRangeError && (
            <div role="alert" className="px-3.5 py-2 bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 text-[11px] font-semibold">
              {scheduleRangeError}
            </div>
          )}
          {ticket.isPaused && ticket.pausedAt && (
            <div className="px-3.5 py-2 bg-amber-50/70 flex items-center justify-between gap-4 text-xs">
              <span className="text-amber-800 font-semibold">Paused Since</span>
              <span className="font-mono font-semibold text-amber-900 text-right">
                {new Date(ticket.pausedAt).toLocaleString()}
              </span>
            </div>
          )}
          <div className="px-3.5 py-2 flex items-center justify-between gap-4 text-xs">
            <span className="text-ink-subtle font-medium">Active Labor Time</span>
            {canEditSchedule && (isEditingInfo || isEditingTimes) ? (
              <div className="flex items-center gap-1.5 font-mono">
                <input
                  type="number"
                  min={0}
                  aria-label="Edit Active Labor Hours"
                  value={editActiveHours}
                  onChange={(e) => {
                    setEditActiveHours(e.target.value);
                    setHasManualActiveLaborEdit(true);
                  }}
                  className="w-20 px-2 py-1 bg-surface border border-line rounded-lg text-xs font-semibold text-ink text-right focus:border-orange-500 focus:outline-none"
                />
                <span className="text-ink-subtle">h</span>
                <input
                  type="number"
                  min={0}
                  max={59}
                  aria-label="Edit Active Labor Minutes"
                  value={editActiveMinutes}
                  onChange={(e) => {
                    setEditActiveMinutes(e.target.value);
                    setHasManualActiveLaborEdit(true);
                  }}
                  className="w-14 px-2 py-1 bg-surface border border-line rounded-lg text-xs font-semibold text-ink text-right focus:border-orange-500 focus:outline-none"
                />
                <span className="text-ink-subtle">m</span>
                <input
                  type="number"
                  min={0}
                  max={59}
                  aria-label="Edit Active Labor Seconds"
                  value={editActiveSeconds}
                  onChange={(e) => {
                    setEditActiveSeconds(e.target.value);
                    setHasManualActiveLaborEdit(true);
                  }}
                  className="w-14 px-2 py-1 bg-surface border border-line rounded-lg text-xs font-semibold text-ink text-right focus:border-orange-500 focus:outline-none"
                />
                <span className="text-ink-subtle">s</span>
              </div>
            ) : (
              <span data-testid="active-labor-time" className="font-mono font-semibold text-ink text-right">
                {formatMinutes(ticket.activeMinutes)}
              </span>
            )}
          </div>
          <div className="px-3.5 py-2 flex items-center justify-between gap-4 text-xs">
            <span className="text-ink-subtle font-medium">Total Elapsed Time</span>
            <span data-testid="elapsed-labor-time" className="font-mono font-semibold text-ink text-right">
              {canEditSchedule && (isEditingInfo || isEditingTimes) && computedScheduleSeconds !== null
                ? formatMinutes(computedScheduleSeconds / 60)
                : formatMinutes(ticket.elapsedMinutes)}
            </span>
          </div>
          {timeFields.map((f) => {
            const editingSchedule = canEditSchedule && (isEditingInfo || isEditingTimes);
            const previewMonth =
              editingSchedule && f.no === '07' && /^\d{4}-\d{2}-\d{2}$/.test(editDateStarted)
                ? new Intl.DateTimeFormat('en-US', {
                    timeZone: 'Asia/Manila',
                    month: 'long',
                    year: 'numeric',
                  }).format(new Date(`${editDateStarted}T12:00:00+08:00`))
                : null;
            return (
              <div
                key={f.no}
                className="px-3.5 py-2 flex items-center justify-between gap-4 text-xs"
              >
                <span className="text-ink-subtle font-medium">
                  {f.label}
                </span>
                {editingSchedule && f.no === '08' ? (
                  <input
                    type="date"
                    max={todayManila}
                    aria-label="Edit Date Started"
                    value={editDateStarted}
                    onChange={(e) => handleScheduleFieldChange('dateStarted', e.target.value)}
                    className="px-2 py-1 bg-surface border border-line rounded-lg text-xs font-mono font-semibold text-ink focus:border-orange-500 focus:outline-none"
                  />
                ) : editingSchedule && f.no === '09' ? (
                  <input
                    type="time"
                    step="1"
                    aria-label="Edit Time Started"
                    value={editTimeStarted}
                    onChange={(e) => handleScheduleFieldChange('timeStarted', e.target.value)}
                    className="px-2 py-1 bg-surface border border-line rounded-lg text-xs font-mono font-semibold text-ink focus:border-orange-500 focus:outline-none"
                  />
                ) : editingSchedule && f.no === '12' ? (
                  <input
                    type="date"
                    max={todayManila}
                    aria-label="Edit Date Finished"
                    value={editDateFinished}
                    onChange={(e) => handleScheduleFieldChange('dateFinished', e.target.value)}
                    className="px-2 py-1 bg-surface border border-line rounded-lg text-xs font-mono font-semibold text-ink focus:border-orange-500 focus:outline-none"
                  />
                ) : editingSchedule && f.no === '10' ? (
                  <input
                    type="time"
                    step="1"
                    aria-label="Edit Time Finished"
                    value={editTimeFinished}
                    onChange={(e) => handleScheduleFieldChange('timeFinished', e.target.value)}
                    className="px-2 py-1 bg-surface border border-line rounded-lg text-xs font-mono font-semibold text-ink focus:border-orange-500 focus:outline-none"
                  />
                ) : editingSchedule && f.no === '11' && (activeLaborDirty || computedScheduleSeconds !== null) ? (
                  <span className="font-mono font-semibold text-ink text-right">
                    {formatDurationHMS(editedActiveSeconds / 3600)}
                  </span>
                ) : (
                  <span className="font-mono font-semibold text-ink text-right">
                    {previewMonth ?? f.value}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
