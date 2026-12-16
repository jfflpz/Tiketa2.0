// @spec BF-01: Reliable Ticket Intake & Safe Error Handling
// @spec BF-03: Remove Fabricated Initial Chat Message
// @spec BF-04: Authoritative Fresh Ticket Tracking
import type { AppSliceCreator } from '../types';
import type { Ticket, TaskCategoryCode } from '../../types/ticket';
import { TASK_CATEGORIES } from '../../constants/domain';
import {
  ticketsApi,
  directoryApi,
  locationApi,
  setMatchToken,
  type CoworkerPreviewOut,
  type EmployeeLookupResult,
  type EmployeeMatchOut,
  type LocationObservationInput,
  type LocationObservationOut,
} from '../../api/client';
import {
  getOrCreateKioskSessionId,
  getPersistedEmployeeTickets,
  persistEmployeeTickets,
  getPersistedMatchToken,
  persistMatchToken,
  getPersistedEmployeeProfile,
  persistEmployeeProfile,
} from '../../utils/session';
import { normalizeApiError } from '../../utils/errorUtils';

export interface PublicIntakeSlice {
  trackedTicket: Ticket | null;
  publicReceipt: Ticket | null;
  employeeMatchToken: string | null;
  employeeProfile: {
    employeeId?: string;
    fullName: string;
    company: string;
    location: string;
    department: string;
  } | null;
  setTrackedTicket: (ticket: Ticket | null) => void;
  setPublicReceipt: (ticket: Ticket | null) => void;
  setEmployeeMatch: (
    token: string | null,
    profile: PublicIntakeSlice['employeeProfile']
  ) => void;
  clearPublicIntake: () => void;
  lookupEmployeeApi: (query: string) => Promise<EmployeeLookupResult | null>;
  matchEmployeeApi: (employeeId: string, email: string) => Promise<EmployeeMatchOut>;
  previewCoworkerApi: (employeeId: string, matchToken: string) => Promise<CoworkerPreviewOut>;
  recordLocationObservationApi: (input: LocationObservationInput) => Promise<LocationObservationOut | null>;
  submitTicketApi: (input: {
    employeeId: string;
    actualRequesterEmployeeId?: string | null;
    actualRequesterProfile?: {
      employeeId?: string;
      fullName: string;
      company: string;
      location: string;
      department: string;
    } | null;
    taskCode: TaskCategoryCode;
    description: string;
    siteLocation?: string | null;
    taskTitle?: string;
    matchToken: string;
    observationId?: string | null;
    companyName?: string;
    locationName?: string;
    departmentName?: string;
    requestorName?: string;
  }) => Promise<Ticket | null>;
  trackTicketApi: (code: string) => Promise<Ticket | null>;
  hydrateKioskEmployeeTickets: () => Promise<void>;
}

export const createPublicIntakeSlice: AppSliceCreator<PublicIntakeSlice> = (set, get) => ({
  trackedTicket: null,
  publicReceipt: null,
  employeeMatchToken: getPersistedMatchToken(),
  employeeProfile: getPersistedEmployeeProfile(),

  setTrackedTicket: (ticket) => set({ trackedTicket: ticket }),
  setPublicReceipt: (ticket) => set({ publicReceipt: ticket }),
  setEmployeeMatch: (token, profile) => {
    setMatchToken(token);
    persistMatchToken(token);
    persistEmployeeProfile(profile);
    set({
      employeeMatchToken: token,
      employeeProfile: profile,
    });
  },
  clearPublicIntake: () => {
    setMatchToken(null);
    persistMatchToken(null);
    persistEmployeeProfile(null);
    set({
      trackedTicket: null,
      publicReceipt: null,
      employeeMatchToken: null,
      employeeProfile: null,
    });
  },

  lookupEmployeeApi: async (query: string) => {
    try {
      return await directoryApi.lookupEmployee(query);
    } catch {
      return null;
    }
  },

  matchEmployeeApi: async (employeeId: string, email: string) => {
    const sessionId = getOrCreateKioskSessionId();
    const res = await directoryApi.matchEmployee(
      { employee_id: employeeId, email },
      sessionId
    );
    if (res && res.match_token) {
      setMatchToken(res.match_token);
      const profile = {
        employeeId: employeeId.trim(),
        fullName: res.employee.full_name,
        company: res.employee.company_name,
        location: res.employee.location_name,
        department: res.employee.department_name,
      };
      persistMatchToken(res.match_token);
      persistEmployeeProfile(profile);
      set({
        employeeMatchToken: res.match_token,
        employeeProfile: profile,
      });
      // Automatically refresh employee tickets in background with new match token
      get().fetchMyEmployeeTickets();
    }
    return res;
  },

  previewCoworkerApi: async (employeeId: string, matchToken: string) => {
    const sessionId = getOrCreateKioskSessionId();
    return await directoryApi.previewCoworker(
      { employee_id: employeeId.trim(), match_token: matchToken },
      sessionId
    );
  },

  recordLocationObservationApi: async (input: LocationObservationInput) => {
    const sessionId = getOrCreateKioskSessionId();
    try {
      return await locationApi.recordObservation(
        { ...input, session_id: sessionId },
        sessionId
      );
    } catch {
      return null;
    }
  },

  submitTicketApi: async (input) => {
    const taskMeta = TASK_CATEGORIES.find((c) => c.code === input.taskCode);
    const now = new Date();
    const sessionId = getOrCreateKioskSessionId();

    try {
      const cleanEmpId = input.employeeId.trim();
      const isNumericEmpId = /^[0-9]{1,50}$/.test(cleanEmpId);
      const res = await ticketsApi.submitPublicTicket(
        {
          employee_id: isNumericEmpId ? cleanEmpId : undefined,
          actual_requester_employee_id: input.actualRequesterEmployeeId || undefined,
          task_code: input.taskCode,
          reported_issue_code: input.taskCode,
          description: input.description,
          ...(input.siteLocation?.trim() ? { site_location: input.siteLocation.trim() } : {}),
          match_token: input.matchToken,
          observation_id: input.observationId ?? null,
        },
        sessionId
      );

      const isOnBehalfSubmission = Boolean(
        input.actualRequesterEmployeeId &&
          input.actualRequesterEmployeeId.trim() !== input.employeeId.trim()
      );
      const affectedProfile = isOnBehalfSubmission ? input.actualRequesterProfile : null;
      const newTicket: Ticket = {
        id: res.id || 't-' + Date.now(),
        ticketCode: res.ticket_code,
        company: res.company_name ?? affectedProfile?.company ?? input.companyName ?? 'Pangasinan Five Star Bus Co.',
        companyCode: 'FS',
        mode: 'SITE',
        department: res.department_name ?? affectedProfile?.department ?? input.departmentName ?? 'Operations',
        departmentCode: 'OPS',
        requestor:
          res.requester_name ??
          affectedProfile?.fullName ??
          (isOnBehalfSubmission ? `Employee #${input.actualRequesterEmployeeId}` : input.requestorName) ??
          'Terminal Staff',
        employeeId:
          res.employee_id_number ??
          (isOnBehalfSubmission ? input.actualRequesterEmployeeId || undefined : input.employeeId),
        reporterName:
          res.reporter_name ??
          (isOnBehalfSubmission ? input.requestorName ?? undefined : undefined),
        task: res.task_name || input.taskTitle || (taskMeta ? taskMeta.name : input.taskCode),
        taskCode: input.taskCode,
        description: input.description,
        month: now.toLocaleString('default', { month: 'long', year: 'numeric' }),
        dateStarted: now.toISOString().split('T')[0],
        timeStarted: now.toTimeString().split(' ')[0],
        status: (res.status as any) || 'OPEN',
        location: res.location_name ?? affectedProfile?.location ?? input.locationName ?? 'Pasay Terminal',
        locationCode: 'PSY',
        siteLocation: res.site_location ?? (input.siteLocation?.trim() || null),
        priority: taskMeta ? taskMeta.defaultPriority : 'Medium',
        intakeSource: 'PC Kiosk',
        createdAt: res.created_at || now.toISOString(),
        messages: [],
      };

      const nextEmployeeTickets = [
        newTicket,
        ...get().employeeTickets.filter((t) => t.ticketCode !== newTicket.ticketCode),
      ];
      persistEmployeeTickets(nextEmployeeTickets);

      set({
        publicReceipt: newTicket,
        employeeTickets: nextEmployeeTickets,
      });

      get().addToast(
        `Ticket ${newTicket.ticketCode} Submitted!`,
        `Saved to central IT database (${newTicket.location})`,
        'success'
      );

      return newTicket;
    } catch (err: unknown) {
      const msg = normalizeApiError(err, 'Failed to submit ticket to server');
      get().addToast('Submission Error', msg, 'warning');
      return null;
    }
  },

  trackTicketApi: async (code: string) => {
    const cleanCode = code.trim().toUpperCase();

    // Query server first for authoritative ticket status
    try {
      const res = await ticketsApi.trackTicket(cleanCode);
      if (res && res.ticket_code) {
        const existing = get().employeeTickets.find(
          (t) => t.ticketCode.toUpperCase() === cleanCode
        );

        const taskMeta = TASK_CATEGORIES.find((c) => c.code === (res as any).task_code);
        const createdAt = res.created_at || new Date().toISOString();
        const dateObj = new Date(createdAt);

        const trackedTicket: Ticket = {
          id: (res as any).id || existing?.id || 'tracked-' + res.ticket_code,
          ticketCode: res.ticket_code,
          company: (res as any).company_name || existing?.company || 'Pangasinan Five Star Bus Co.',
          companyCode: existing?.companyCode || 'FS',
          location: (res as any).location_name || existing?.location || 'Terminal Station',
          locationCode: existing?.locationCode || 'TERM',
          siteLocation: (res as any).site_location ?? existing?.siteLocation ?? null,
          department: (res as any).department_name || existing?.department || 'Operations',
          departmentCode: existing?.departmentCode || 'OPS',
          requestor: (res as any).requester_name || existing?.requestor || 'Terminal Employee',
          task:
            (res as any).task_name ||
            (taskMeta ? taskMeta.name : (res as any).task_code) ||
            existing?.task ||
            'IT Support Request',
          taskCode: ((res as any).task_code as TaskCategoryCode) || existing?.taskCode || 'NET-CFG',
          description:
            (res as any).description ||
            existing?.description ||
            `Ticket ${res.ticket_code} status: ${res.status}`,
          month: dateObj.toLocaleString('default', {
            month: 'long',
            year: 'numeric',
          }),
          dateStarted: createdAt.includes('T')
            ? createdAt.split('T')[0]
            : new Date().toISOString().split('T')[0],
          timeStarted: createdAt.includes('T')
            ? new Date(createdAt).toLocaleTimeString([], { hour12: false })
            : '00:00:00',
          status: (res.status as any) || existing?.status || 'OPEN',
          priority: existing?.priority || (taskMeta ? taskMeta.defaultPriority : 'Medium'),
          createdAt: createdAt,
          mode: existing?.mode || 'SITE',
          intakeSource: 'PC Kiosk',
          messages: existing?.messages || [],
        };

        // Note: Store dedicated trackedTicket / publicReceipt.
        // DO NOT mutate state.tickets (reserved for authenticated staff queue).
        set({
          trackedTicket,
          publicReceipt: trackedTicket,
        });

        return trackedTicket;
      }
    } catch (err) {
      // Fall back to existing cached ticket if network fails
      const cached =
        get().employeeTickets.find((t) => t.ticketCode.toUpperCase() === cleanCode) ||
        (get().trackedTicket?.ticketCode.toUpperCase() === cleanCode ? get().trackedTicket : null);
      if (cached) {
        set({ trackedTicket: cached, publicReceipt: cached });
        return cached;
      }
    }

    return null;
  },

  hydrateKioskEmployeeTickets: async () => {
    // 1. Restore match token and profile from localStorage if not already in memory
    const persistedToken = getPersistedMatchToken();
    const persistedProfile = getPersistedEmployeeProfile();
    if (persistedToken && !get().employeeMatchToken) {
      setMatchToken(persistedToken);
      set({
        employeeMatchToken: persistedToken,
        employeeProfile: persistedProfile,
      });
    }

    // 2. Restore recent employee tickets from localStorage
    const persistedTickets = getPersistedEmployeeTickets();
    if (persistedTickets && persistedTickets.length > 0) {
      const current = get().employeeTickets || [];
      const currentCodes = new Set(current.map((t) => t.ticketCode?.toUpperCase()));
      const toAdd = persistedTickets.filter(
        (t) => t && t.ticketCode && !currentCodes.has(t.ticketCode.toUpperCase())
      );
      if (toAdd.length > 0) {
        set({ employeeTickets: [...toAdd, ...current] });
      }
    }

    // 3. If we have a match token, pull authoritative server tickets first to avoid N+1 trackTicket calls
    const beforeRefreshCodes = new Set(
      (get().employeeTickets || []).map((t) => t.ticketCode?.toUpperCase()).filter(Boolean)
    );
    let myTicketsSucceeded = false;
    if (get().employeeMatchToken) {
      try {
        myTicketsSucceeded = Boolean(await get().fetchMyEmployeeTickets());
      } catch {
        myTicketsSucceeded = false;
      }
    }

    // 4. Refresh remaining recent local tickets not covered by my-tickets (or when unauthenticated)
      const allTickets = get().employeeTickets || [];
      const activeCandidates = allTickets
        .filter((t) => t.ticketCode && t.status !== 'CLSD' && (!myTicketsSucceeded || !beforeRefreshCodes.has(t.ticketCode.toUpperCase())))
        .slice(0, 4);

      if (activeCandidates.length > 0) {
        const updatedTickets = [...allTickets];
        let hasUpdates = false;

        await Promise.allSettled(
          activeCandidates.map(async (t) => {
            try {
              const live = await ticketsApi.trackTicket(t.ticketCode);
              if (live && live.status && live.status !== t.status) {
                const idx = updatedTickets.findIndex(
                  (item) => item.ticketCode?.toUpperCase() === t.ticketCode.toUpperCase()
                );
                if (idx !== -1) {
                  updatedTickets[idx] = {
                    ...updatedTickets[idx],
                    status: live.status as any,
                  };
                  hasUpdates = true;
                }
              }
            } catch {
              // Ignore rate-limit / network hiccups silently
            }
          })
        );

        if (hasUpdates) {
          set({ employeeTickets: updatedTickets });
          persistEmployeeTickets(updatedTickets);
        }
      }
  },
});
