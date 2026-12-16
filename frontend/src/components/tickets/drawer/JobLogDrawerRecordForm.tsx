import React, { useState } from 'react';
import { Edit2, Check, Pause, Play, Clock } from 'lucide-react';
import { useAppStore } from '../../../store/useAppStore';
import { ticketsApi, assetsApi, type AssetOut, type RiskLevel } from '../../../api/client';
import { canEditTicket } from '../../../store/slices/ticketOperationsSlice';
import type { Ticket, SupportMode, TicketStatus } from '../../../types/ticket';
import type { TeamMember } from '../../../types/team';
import { DiagnosedTaskSelector } from '../DiagnosedTaskSelector';
import { TicketChecklistSection } from '../checklist/TicketChecklistSection';
import { formatPersonNameLastFirst } from '../../../utils/nameFormat';
import { formatDurationHMS, formatMinutesHMS, formatStandardTime } from '../../../utils/timeFormat';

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

  const [isTogglingPause, setIsTogglingPause] = useState(false);
  const [pauseError, setPauseError] = useState<string | null>(null);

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
  const [editDateStarted, setEditDateStarted] = useState(ticket.dateStarted || '');
  const [editTimeStarted, setEditTimeStarted] = useState(ticket.timeStarted || '');
  const [editDateFinished, setEditDateFinished] = useState(ticket.dateFinished || '');
  const [editTimeFinished, setEditTimeFinished] = useState(ticket.timeFinished || '');
  const [companyAssets, setCompanyAssets] = useState<AssetOut[]>([]);
  const [isSavingInfo, setIsSavingInfo] = useState(false);

  const [isEditingDiagnosis, setIsEditingDiagnosis] = useState(false);
  const [editDiagnosis, setEditDiagnosis] = useState(ticket.technicianDiagnosis || ticket.description || '');
  const [isSavingDiagnosis, setIsSavingDiagnosis] = useState(false);
  const [confirmSaveTarget, setConfirmSaveTarget] = useState<'info' | 'diagnosis' | null>(null);
  const [confirmDiscardTarget, setConfirmDiscardTarget] = useState<'info' | 'diagnosis' | null>(null);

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
      editDateStarted !== (ticket.dateStarted || '') ||
      editTimeStarted !== (ticket.timeStarted || '') ||
      editDateFinished !== (ticket.dateFinished || '') ||
      editTimeFinished !== (ticket.timeFinished || ''));

  const isDiagnosisDirty = isEditingDiagnosis && editDiagnosis !== initialDiagnosis;

  React.useEffect(() => {
    onDirtyChange?.(isInfoDirty || isDiagnosisDirty);
  }, [isInfoDirty, isDiagnosisDirty, onDirtyChange]);

  React.useEffect(() => {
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
    setEditDateStarted(ticket.dateStarted || '');
    setEditTimeStarted(ticket.timeStarted || '');
    setEditDateFinished(ticket.dateFinished || '');
    setEditTimeFinished(ticket.timeFinished || '');
    setEditDiagnosis(ticket.technicianDiagnosis || ticket.description || '');
    setIsEditingInfo(false);
    setIsEditingDiagnosis(false);
    setConfirmSaveTarget(null);
    setConfirmDiscardTarget(null);
  }, [ticket, serverDictionaries]);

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

  const handleSaveInfo = async () => {
    setIsSavingInfo(true);
    try {
      const initialOverride =
        ticket.riskSource === 'override' && ticket.resolvedRisk ? ticket.resolvedRisk : '';
      const riskChanged =
        currentUser?.role !== 'intern' && editResolvedRisk !== initialOverride;
      const normalizeTimeVal = (val: string) => {
        const clean = val.trim();
        return /^\d{2}:\d{2}$/.test(clean) ? `${clean}:00` : clean;
      };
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
        ...(editDateStarted && editDateStarted !== (ticket.dateStarted || '')
          ? { date_started: editDateStarted }
          : {}),
        ...(editTimeStarted && editTimeStarted !== (ticket.timeStarted || '')
          ? { time_started: normalizeTimeVal(editTimeStarted) }
          : {}),
        ...(editDateFinished && editDateFinished !== (ticket.dateFinished || '')
          ? { date_finished: editDateFinished }
          : {}),
        ...(editTimeFinished && editTimeFinished !== (ticket.timeFinished || '')
          ? { time_finished: normalizeTimeVal(editTimeFinished) }
          : {}),
        ...(riskChanged
          ? { resolved_risk: editResolvedRisk ? editResolvedRisk : null }
          : {}),
      });
      addToast('Record Updated', 'Terminal and requestor details updated successfully', 'success');
      setIsEditingInfo(false);
      await Promise.all([fetchQueueApi(), fetchInspectedTicketApi(ticket.id)]);
    } catch (err) {
      addToast('Update Failed', err instanceof Error ? err.message : 'Failed to save record info', 'warning');
    } finally {
      setIsSavingInfo(false);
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
      addToast('Update Failed', err instanceof Error ? err.message : 'Failed to update diagnosis', 'warning');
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
              {(isOwner || isSupervisorOrAdmin) && (!isEditingInfo ? (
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
                          setEditDateStarted(ticket.dateStarted || '');
                          setEditTimeStarted(ticket.timeStarted || '');
                          setEditDateFinished(ticket.dateFinished || '');
                          setEditTimeFinished(ticket.timeFinished || '');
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
                        disabled={isSavingInfo}
                        onClick={() => {
                          if (isInfoDirty) {
                            setConfirmSaveTarget('info');
                          } else {
                            setIsEditingInfo(false);
                          }
                        }}
                        className="px-2.5 py-0.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-[11px] font-semibold shadow-xs press-fx
                        inline-flex items-center gap-1"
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
                    disabled={!isOwner && !isSupervisorOrAdmin}
                    align="right"
                  />
                </div>
              ) : f.no === '02' ? (
                /* Support Mode (Col #02) */
                (isOwner || isSupervisorOrAdmin) ? (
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
                (isOwner || isSupervisorOrAdmin) ? (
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
                    .filter((m) => (m.systemRole === 'it' || m.systemRole === 'intern' || m.systemRole === 'supervisor' || m.systemRole === 'admin') && m.is_active !== false)
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({m.systemRole === 'admin' ? 'Admin' : m.systemRole === 'supervisor' ? 'Supervisor' : m.primaryLocation.split(' ')[0]})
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
                    {(isOwner || isSupervisorOrAdmin) && (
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
        </div>
        {/* Group 3: Timestamps & Duration */}
        <div className="bg-canvas border border-line rounded-2xl divide-y divide-line overflow-hidden">
          <div className="px-3.5 py-2 bg-zinc-100/70 dark:bg-zinc-800/70 text-[11px] font-bold text-ink-subtle uppercase tracking-wider flex items-center justify-between gap-2">
            <span>3. Timestamps &amp; Active Labor Duration</span>
            {ticket.status === 'PROG' && (
              <div className="flex items-center gap-2">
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
              </div>
            )}
          </div>
          {pauseError && (
            <div role="alert" className="px-3.5 py-2 bg-rose-50 text-rose-700 text-[11px] font-semibold">
              {pauseError}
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
            <span data-testid="active-labor-time" className="font-mono font-semibold text-ink text-right">
              {formatMinutes(ticket.activeMinutes)}
            </span>
          </div>
          <div className="px-3.5 py-2 flex items-center justify-between gap-4 text-xs">
            <span className="text-ink-subtle font-medium">Total Elapsed Time</span>
            <span data-testid="elapsed-labor-time" className="font-mono font-semibold text-ink text-right">
              {formatMinutes(ticket.elapsedMinutes)}
            </span>
          </div>
          {timeFields.map((f) => (
            <div
              key={f.no}
              className="px-3.5 py-2 flex items-center justify-between gap-4 text-xs"
            >
              <span className="text-ink-subtle font-medium">
                {f.label}
              </span>
              {isEditingInfo && f.no === '08' ? (
                <input
                  type="date"
                  aria-label="Edit Date Started"
                  value={editDateStarted}
                  onChange={(e) => setEditDateStarted(e.target.value)}
                  className="px-2 py-1 bg-surface border border-line rounded-lg text-xs font-mono font-semibold text-ink focus:border-orange-500 focus:outline-none"
                />
              ) : isEditingInfo && f.no === '09' ? (
                <input
                  type="time"
                  step="1"
                  aria-label="Edit Time Started"
                  value={editTimeStarted}
                  onChange={(e) => setEditTimeStarted(e.target.value)}
                  className="px-2 py-1 bg-surface border border-line rounded-lg text-xs font-mono font-semibold text-ink focus:border-orange-500 focus:outline-none"
                />
              ) : isEditingInfo && f.no === '12' ? (
                <input
                  type="date"
                  aria-label="Edit Date Finished"
                  value={editDateFinished}
                  onChange={(e) => setEditDateFinished(e.target.value)}
                  className="px-2 py-1 bg-surface border border-line rounded-lg text-xs font-mono font-semibold text-ink focus:border-orange-500 focus:outline-none"
                />
              ) : isEditingInfo && f.no === '10' ? (
                <input
                  type="time"
                  step="1"
                  aria-label="Edit Time Finished"
                  value={editTimeFinished}
                  onChange={(e) => setEditTimeFinished(e.target.value)}
                  className="px-2 py-1 bg-surface border border-line rounded-lg text-xs font-mono font-semibold text-ink focus:border-orange-500 focus:outline-none"
                />
              ) : (
                <span className="font-mono font-semibold text-ink text-right">
                  {f.value}
                </span>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
