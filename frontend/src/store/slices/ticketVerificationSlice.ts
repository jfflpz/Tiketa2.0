import type { AppSliceCreator } from '../types';
import type { Ticket } from '../../types/ticket';
import {
  ticketsApi,
  extractApiErrorMessage,
  setEmployeeToken,
  type TicketDelegationCreate,
  type TicketDelegationOut,
} from '../../api/client';
import { mapStaffTicket } from '../../utils/mapStaffTicket';
import { getPersistedEmployeeTickets, persistEmployeeProfile, persistEmployeeTickets, persistMatchToken } from '../../utils/session';

export type VerificationViewStatus =
  | 'idle'
  | 'loading'
  | 'not_found'
  | 'expired'
  | 'forbidden'
  | 'network_error'
  | 'needs_identity'
  | 'verified';

export interface TicketVerificationSlice {
  verifyTicketCode: string | null;
  verifyToken: string | null;
  verificationStatus: VerificationViewStatus;
  verificationErrorMessage: string | null;
  verifiedTicket: Ticket | null;
  verifiedTicketCanClose: boolean;
  verifiedTicketCanReopen: boolean;
  employeeTickets: Ticket[];
  ticketDelegations: Record<string, TicketDelegationOut[]>;
  isVerifyingIdentity: boolean;
  unlockedTicketCodes: Record<string, boolean>;

  setVerifyTicketCode: (code: string | null, token?: string | null) => void;
  unlockTicketVerification: (ticketCode: string) => void;
  copyTicketShareLink: (
    ticketCode: string,
    ticketId?: string,
    options?: { mode?: 'auto' | 'validation' | 'tracking' }
  ) => Promise<{
    success: boolean;
    link: string;
    type?: 'closure' | 'email_sent' | 'tracking' | 'error';
  }>;
  verificationModalTicketId: string | null;
  openVerificationModal: (ticketId: string) => void;
  closeVerificationModal: () => void;

  initiateVerificationFlow: (code: string, token?: string | null) => Promise<void>;
  verifyEmployeeIdentity: (employeeId: string, email?: string) => Promise<boolean>;
  verifyTicketWithMatchSession: (ticketCode: string) => Promise<boolean>;
  fetchMyEmployeeTickets: () => Promise<boolean>;
  fetchTicketDelegations: (ticketId: string) => Promise<TicketDelegationOut[]>;
  grantTicketDelegation: (ticketId: string, payload: TicketDelegationCreate) => Promise<TicketDelegationOut | null>;
  revokeTicketDelegation: (ticketId: string, delegationId: string) => Promise<boolean>;
  confirmVerifiedClosure: (ticketId: string, remarks?: string, token?: string) => Promise<boolean>;
  reopenVerifiedTicket: (ticketId: string, reason: string) => Promise<boolean>;
  clearVerificationContext: () => void;
}

const getInitialUrlParams = (): { code: string | null; token: string | null } => {
  if (typeof window === 'undefined') return { code: null, token: null };
  try {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('verifyTicket') || params.get('ticket') || null;
    const token = params.get('token') || null;
    return { code, token };
  } catch {
    return { code: null, token: null };
  }
};

let verificationSequence = 0;

export const createTicketVerificationSlice: AppSliceCreator<TicketVerificationSlice> = (set, get) => {
  const initialParams = getInitialUrlParams();

  return {
    verifyTicketCode: initialParams.code,
    verifyToken: initialParams.token,
    verificationStatus: 'idle',
    verificationErrorMessage: null,
    verifiedTicket: null,
    verifiedTicketCanClose: true,
    verifiedTicketCanReopen: true,
    employeeTickets: getPersistedEmployeeTickets(),
    ticketDelegations: {},
    isVerifyingIdentity: false,
    unlockedTicketCodes: {},
    verificationModalTicketId: null,

    setVerifyTicketCode: (code, token) => {
      set({
        verifyTicketCode: code,
        verifyToken: token || null,
      });
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        if (code) {
          url.searchParams.set('verifyTicket', code);
          if (token) {
            url.searchParams.set('token', token);
          } else {
            url.searchParams.delete('token');
          }
        } else {
          url.searchParams.delete('verifyTicket');
          url.searchParams.delete('ticket');
          url.searchParams.delete('token');
        }
        window.history.replaceState({}, '', url.toString());
      }
      if (code) {
        get().initiateVerificationFlow(code, token);
      } else {
        get().clearVerificationContext();
      }
    },

    unlockTicketVerification: (ticketCode) =>
      set((state) => ({
        unlockedTicketCodes: {
          ...state.unlockedTicketCodes,
          [ticketCode.trim().toUpperCase()]: true,
        },
      })),

    initiateVerificationFlow: async (code: string, token?: string | null) => {
      const cleanCode = code.trim().toUpperCase();
      const currentSeq = ++verificationSequence;

      // When arriving via closure link with token, require Employee ID & email first
      if (token && !get().unlockedTicketCodes[cleanCode]) {
        set({
          verificationStatus: 'needs_identity',
          verificationErrorMessage: null,
          verifyTicketCode: cleanCode,
          verifyToken: token,
        });
        return;
      }

      set({
        verificationStatus: 'loading',
        verificationErrorMessage: null,
        verifyTicketCode: cleanCode,
        verifyToken: token || null,
      });

      try {
        const res = await ticketsApi.verifyAccess(cleanCode, {
          token: token || undefined,
        });

        // Drop out-of-order responses to prevent race condition
        if (currentSeq !== verificationSequence) return;

        setEmployeeToken(res.access_token);
        const mapped = mapStaffTicket(res.ticket, get().serverDictionaries);

        set((state) => ({
          verifiedTicket: mapped,
          verifiedTicketCanClose: res.can_close ?? true,
          verifiedTicketCanReopen: res.can_reopen ?? true,
          verificationStatus: 'verified',
          verificationErrorMessage: null,
          unlockedTicketCodes: {
            ...state.unlockedTicketCodes,
            [cleanCode]: true,
          },
          tickets: [
            mapped,
            ...state.tickets.filter((t) => t.id !== mapped.id && t.ticketCode !== mapped.ticketCode),
          ],
        }));

      if (get().employeeMatchToken) {
        await get().fetchMyEmployeeTickets();
      }
    } catch (err: any) {
        if (currentSeq !== verificationSequence) return;

        const status = err.response?.status;
        const detail = err.response?.data?.detail;
        const msg = extractApiErrorMessage(err, 'Unable to verify ticket');

        if (status === 404) {
          set({
            verificationStatus: 'not_found',
            verificationErrorMessage: typeof detail === 'string' ? detail : 'Ticket not found. Please verify the ticket code.',
            verifiedTicket: null,
          });
        } else if (
          status === 410 ||
          (status === 400 && String(detail).toLowerCase().includes('expired'))
        ) {
          set({
            verificationStatus: 'expired',
            verificationErrorMessage:
              typeof detail === 'string'
                ? detail
                : 'This verification link has expired (72-hour window). Please contact IT Support for a new verification link.',
            verifiedTicket: null,
          });
          } else if (
            status === 401 ||
            (status === 403 && typeof detail === 'string' && detail.toLowerCase().includes('verification required'))
          ) {
            set({
              verificationStatus: 'needs_identity',
              verificationErrorMessage: null,
              verifiedTicket: null,
            });
          } else if (status === 403) {
            set({
              verificationStatus: 'forbidden',
              verificationErrorMessage:
                typeof detail === 'string'
                  ? detail
                  : 'Access denied: You are not authorized to view this ticket.',
              verifiedTicket: null,
            });
        } else if (!err.response || status >= 500) {
          set({
            verificationStatus: 'network_error',
            verificationErrorMessage: !err.response
              ? 'Unable to connect to server. Please check your network connection.'
              : 'Server error encountered. Please try again.',
            verifiedTicket: null,
          });
        } else {
          set({
            verificationStatus: 'forbidden',
            verificationErrorMessage: msg,
            verifiedTicket: null,
          });
        }
      }
    },

    verifyEmployeeIdentity: async (employeeId: string, email?: string) => {
      const code = get().verifyTicketCode;
      const token = get().verifyToken;
      if (!code) return false;
      const currentSeq = ++verificationSequence;

      set({ isVerifyingIdentity: true, verificationErrorMessage: null });
      try {
        const res = await ticketsApi.verifyAccess(code, {
          employee_id: employeeId.trim(),
          email: email?.trim(),
          token: token || undefined,
        });

        if (currentSeq !== verificationSequence) return false;

        setEmployeeToken(res.access_token);
        const mapped = mapStaffTicket(res.ticket, get().serverDictionaries);

        set((state) => ({
          verifiedTicket: mapped,
          verifiedTicketCanClose: res.can_close ?? true,
          verifiedTicketCanReopen: res.can_reopen ?? true,
          verificationStatus: 'verified',
          isVerifyingIdentity: false,
          verificationErrorMessage: null,
          unlockedTicketCodes: {
            ...state.unlockedTicketCodes,
            [code.trim().toUpperCase()]: true,
          },
          tickets: [
            mapped,
            ...state.tickets.filter((t) => t.id !== mapped.id && t.ticketCode !== mapped.ticketCode),
          ],
        }));

        await get().fetchMyEmployeeTickets();
        return true;
      } catch (err: any) {
        if (currentSeq !== verificationSequence) return false;
        const detail = err.response?.data?.detail;
        const msg = extractApiErrorMessage(err, 'Identity verification failed.');
        set({
          isVerifyingIdentity: false,
          verificationErrorMessage: typeof detail === 'string' ? detail : msg,
        });
        return false;
      }
    },

    verifyTicketWithMatchSession: async (ticketCode: string) => {
      const matchToken = get().employeeMatchToken;
      if (!matchToken) return false;
      const cleanCode = ticketCode.trim().toUpperCase();
      if (!cleanCode) return false;
      try {
        const res = await ticketsApi.verifyAccess(cleanCode, { match_token: matchToken });
        setEmployeeToken(res.access_token);
        const mapped = mapStaffTicket(res.ticket, get().serverDictionaries);
        set((state) => ({
          verifiedTicketCanClose: res.can_close ?? false,
          verifiedTicketCanReopen: res.can_reopen ?? false,
          employeeTickets: state.employeeTickets.map((t) =>
            t.id === mapped.id || t.ticketCode === mapped.ticketCode ? mapped : t
          ),
        }));
        return true;
      } catch {
        return false;
      }
    },

    fetchMyEmployeeTickets: async () => {
      const matchToken = get().employeeMatchToken;
      if (!matchToken) return false;
      const currentSeq = verificationSequence;
      try {
        const res = await ticketsApi.getMyTickets(matchToken);
        if (currentSeq !== verificationSequence) return false;
        if (Array.isArray(res)) {
          const mapped = res.map((item) => mapStaffTicket(item, get().serverDictionaries));
          const serverCodes = new Set(mapped.map((t) => t.ticketCode.toUpperCase()));
          const localOnly = get().employeeTickets.filter(
            (t) => !serverCodes.has(t.ticketCode.toUpperCase())
          );
          const combined = [...mapped, ...localOnly];
          set({ employeeTickets: combined });
          persistEmployeeTickets(combined);
          return true;
        }
        return false;
      } catch (err: any) {
        // Clear expired/unauthorized session so it stops querying on every reload
        if (err?.response?.status === 401) {
          set({ employeeMatchToken: null, employeeProfile: null });
          persistMatchToken(null);
          persistEmployeeProfile(null);
        }
        return false;
      }
    },

    fetchTicketDelegations: async (ticketId: string) => {
      try {
        const rows = await ticketsApi.listDelegations(ticketId, get().employeeMatchToken);
        set((state) => ({
          ticketDelegations: {
            ...state.ticketDelegations,
            [ticketId]: rows,
          },
        }));
        return rows;
      } catch {
        return [];
      }
    },

    grantTicketDelegation: async (ticketId: string, payload: TicketDelegationCreate) => {
      try {
        const created = await ticketsApi.grantDelegation(ticketId, payload, get().employeeMatchToken);
        set((state) => ({
          ticketDelegations: {
            ...state.ticketDelegations,
            [ticketId]: [created, ...(state.ticketDelegations[ticketId] || []).filter((d) => d.id !== created.id)],
          },
        }));
        get().addToast(
          'Delegation Granted',
          `${created.delegate_name || created.delegate_employee_number || 'Employee'} can now access this ticket.`,
          'success'
        );
        return created;
      } catch (err: any) {
        const detail = err.response?.data?.detail;
        const msg = extractApiErrorMessage(err, 'Failed to grant delegation');
        get().addToast('Delegation Failed', typeof detail === 'string' ? detail : msg, 'warning');
        return null;
      }
    },

    revokeTicketDelegation: async (ticketId: string, delegationId: string) => {
      try {
        const revoked = await ticketsApi.revokeDelegation(ticketId, delegationId, get().employeeMatchToken);
        set((state) => ({
          ticketDelegations: {
            ...state.ticketDelegations,
            [ticketId]: (state.ticketDelegations[ticketId] || []).map((d) =>
              d.id === delegationId ? revoked : d
            ),
          },
        }));
        get().addToast('Delegation Revoked', 'Delegate access has been revoked.', 'info');
        return true;
      } catch (err: any) {
        const detail = err.response?.data?.detail;
        const msg = extractApiErrorMessage(err, 'Failed to revoke delegation');
        get().addToast('Revoke Failed', typeof detail === 'string' ? detail : msg, 'warning');
        return false;
      }
    },

    confirmVerifiedClosure: async (ticketId: string, remarks?: string, explicitToken?: string) => {
      const token = explicitToken?.trim() || get().verifyToken || undefined;
      try {
        const res = await ticketsApi.confirmClosure(ticketId, { token, remarks });
        const mapped = mapStaffTicket(res, get().serverDictionaries);

        set((state) => ({
          verifiedTicket: state.verifiedTicket?.id === ticketId ? mapped : state.verifiedTicket,
          employeeTickets: state.employeeTickets.map((t) => (t.id === ticketId ? mapped : t)),
          tickets: state.tickets.map((t) => (t.id === ticketId ? mapped : t)),
        }));

        get().addToast(
          `Verified & Closed ${mapped.ticketCode}`,
          'Ticket closure confirmed and archived in central records.',
          'success'
        );
        return true;
      } catch (err: any) {
        const detail = err.response?.data?.detail;
        const msg = extractApiErrorMessage(err, 'Failed to confirm ticket closure');
        get().addToast('Closure Failed', typeof detail === 'string' ? detail : msg, 'warning');
        return false;
      }
    },

    reopenVerifiedTicket: async (ticketId: string, reason: string) => {
      const token = get().verifyToken || undefined;
      try {
        const res = await ticketsApi.reopenTicket(ticketId, { reason, token });
        const mapped = mapStaffTicket(res, get().serverDictionaries);

        set((state) => ({
          verifiedTicket: state.verifiedTicket?.id === ticketId ? mapped : state.verifiedTicket,
          employeeTickets: state.employeeTickets.map((t) => (t.id === ticketId ? mapped : t)),
          tickets: state.tickets.map((t) => (t.id === ticketId ? mapped : t)),
        }));

        get().addToast(
          `Reopened ${mapped.ticketCode}`,
          'Returned to IT Support active repairs.',
          'info'
        );
        return true;
      } catch (err: any) {
        const detail = err.response?.data?.detail;
        const msg = extractApiErrorMessage(err, 'Failed to reopen ticket');
        get().addToast('Reopen Failed', typeof detail === 'string' ? detail : msg, 'warning');
        return false;
      }
    },

    copyTicketShareLink: async (ticketCode: string, ticketId?: string, options?: { mode?: 'auto' | 'validation' | 'tracking' }) => {
      const origin =
        typeof window !== 'undefined' && window.location.origin
          ? window.location.origin
          : 'http://localhost:5173';
      const trackingLink = `${origin}/?track=${ticketCode}`;
      let link = trackingLink;
      let isClosureCredential = false;
      let emailDispatched = false;

      // Fallback: resolve ticket from store when caller only provides ticketCode
      const codeUpper = ticketCode.trim().toUpperCase();
      const candidateTickets = [
        ...get().tickets,
        ...(get().inspectedTicket ? [get().inspectedTicket!] : []),
        ...(get().workbenchTicket ? [get().workbenchTicket!] : []),
        ...get().employeeTickets,
        ...(get().verifiedTicket ? [get().verifiedTicket!] : []),
      ];
      const resolvedTicket =
        candidateTickets.find((t) => ticketId && t.id === ticketId) ||
        candidateTickets.find((t) => t.ticketCode.toUpperCase() === codeUpper);
      const resolvedTicketId = ticketId || resolvedTicket?.id;

      const requestedMode = options?.mode ?? 'auto';
      const shouldReissueValidation =
        requestedMode === 'validation' ||
        (requestedMode === 'auto' &&
          Boolean(resolvedTicketId) &&
          (!resolvedTicket || resolvedTicket.status === 'RESL'));

      let reissueNotifyStatus: 'sent' | 'skipped_no_email' | 'delivery_failed' | null = null;
      if (shouldReissueValidation && resolvedTicketId) {
        try {
          const reissue = await ticketsApi.reissueVerification(resolvedTicketId);
          reissueNotifyStatus = reissue?.notification_status ?? null;
          if (reissue && reissue.closure_url) {
            link = reissue.closure_url;
            isClosureCredential = true;
          } else if (
            reissue &&
            reissueNotifyStatus !== 'skipped_no_email' &&
            reissueNotifyStatus !== 'delivery_failed'
          ) {
            emailDispatched = true;
          } else {
            const msg =
              reissueNotifyStatus === 'skipped_no_email'
                ? 'Requester has no email and server did not return a validation link.'
                : 'Email delivery failed and server did not return a validation link.';
            get().addToast('Validation Link Unavailable', msg, 'warning');
            return { success: false, link: '', type: 'error' as const };
          }
        } catch (err: unknown) {
          const msg = extractApiErrorMessage(
            err,
            'Could not generate validation link for this resolved ticket.'
          );
          get().addToast('Validation Link Unavailable', msg, 'warning');
          return { success: false, link: '', type: 'error' as const };
        }
      } else if (requestedMode === 'validation' && !resolvedTicketId) {
        get().addToast(
          'Validation Link Unavailable',
          'Ticket record could not be resolved to generate a validation link.',
          'warning'
        );
        return { success: false, link: '', type: 'error' as const };
      }

      let copySuccess = false;
      try {
        if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(link);
          copySuccess = true;
        }
      } catch (err) {
        copySuccess = false;
      }

      if (emailDispatched) {
        if (copySuccess) {
          get().addToast(
            'Verification Email Sent',
            `A secure closure verification email was sent to the employee. Copied public tracking link: ${link}`,
            'info'
          );
        } else {
          get().addToast(
            'Verification Email Sent',
            `A secure closure verification email was sent to the employee. Tracking link: ${link}`,
            'info'
          );
        }
      } else if (isClosureCredential) {
        if (copySuccess) {
          const prefix =
            reissueNotifyStatus === 'delivery_failed'
              ? 'Email delivery failed — send via Viber/Chat'
              : reissueNotifyStatus === 'skipped_no_email'
              ? 'No email on file — send via Viber/Chat'
              : 'Send to employee via Viber/Chat';
          get().addToast(
            'Validation Link Copied!',
            `${prefix}: ${link}`,
            reissueNotifyStatus === 'delivery_failed' ? 'warning' : 'success'
          );
        } else {
          get().addToast(
            'Copy Failed',
            `Could not copy automatically. Link: ${link}`,
            'warning'
          );
        }
      } else {
        if (copySuccess) {
          get().addToast(
            'Tracking Link Copied',
            `Link copied to clipboard: ${link}`,
            'info'
          );
        } else {
          get().addToast(
            'Copy Failed',
            `Could not copy tracking link: ${link}`,
            'warning'
          );
        }
      }

      return {
        success: copySuccess,
        link,
        type: isClosureCredential ? 'closure' : (emailDispatched ? 'email_sent' : 'tracking'),
      };
    },

    clearVerificationContext: () => {
      ++verificationSequence;
      setEmployeeToken(null);
      set({
        verifyTicketCode: null,
        verifyToken: null,
        verificationStatus: 'idle',
        verificationErrorMessage: null,
        verifiedTicket: null,
        verifiedTicketCanClose: true,
        verifiedTicketCanReopen: true,
        isVerifyingIdentity: false,
        employeeTickets: [],
        ticketDelegations: {},
        unlockedTicketCodes: {},
        verificationModalTicketId: null,
      });
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        url.searchParams.delete('verifyTicket');
        url.searchParams.delete('token');
        url.searchParams.delete('ticket');
        window.history.replaceState({}, '', url.toString());
      }
    },

    openVerificationModal: (ticketId) => set({ verificationModalTicketId: ticketId }),
    closeVerificationModal: () => set({ verificationModalTicketId: null }),
  };
};
