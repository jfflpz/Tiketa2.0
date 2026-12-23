import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';
import type { StaffRole } from '../types';
export type { StaffRole };
import { readableError } from '../utils/errorMessages';
import type { SupportMode, TicketStatus } from '../types/ticket';
import { getOrCreateKioskSessionId } from '../utils/session';
import { AccountRequest, AvailabilityStatus, EmployeeProfileRequest, StaffAvailabilityItem } from '../types/team';
import type {
    BranchScheduleCreateInput,
    BranchScheduleItem,
    BranchScheduleStatus,
    CalendarResponse,
    RescheduleActionResult,
    RescheduleRequestItem,
    RescheduleStatus,
} from '../types/calendar';

const BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api/v1';

// In-Memory Access Token (ADR-003: RAM only, zero localStorage exposure)
let inMemoryAccessToken: string | null = null;
let inMemoryEmployeeToken: string | null = null;
let inMemoryMatchToken: string | null = null;

export const setAccessToken = (token: string | null) => {
    inMemoryAccessToken = token;
};

export const getAccessToken = () => inMemoryAccessToken;

export const setEmployeeToken = (token: string | null) => {
    inMemoryEmployeeToken = token;
};

export const getEmployeeToken = () => inMemoryEmployeeToken;

export const setMatchToken = (token: string | null) => {
    inMemoryMatchToken = token;
};

export const getMatchToken = () => inMemoryMatchToken;

const buildKioskMatchHeaders = (matchToken?: string | null): Record<string, string> | undefined => {
    const token = matchToken || inMemoryMatchToken || inMemoryEmployeeToken;
    const headers: Record<string, string> = {};
    if (token) {
        headers['X-Match-Token'] = token;
    }
    const sessionId = getOrCreateKioskSessionId();
    if (sessionId) {
        headers['X-Kiosk-Session-ID'] = sessionId;
    }
    return Object.keys(headers).length ? headers : undefined;
};

export const apiClient = axios.create({
    baseURL: BASE_URL,
    withCredentials: true, // Required for HttpOnly refresh cookie exchange
    headers: {
    'Content-Type': 'application/json',
    },
});

export const isPublicEndpoint = (url?: string): boolean => {
    if (!url) return false;
    return (
        url.startsWith('/tickets/submit') ||
        url.startsWith('/tickets/track') ||
        url.startsWith('/tickets/my-tickets') ||
        url.startsWith('/tickets/public') ||
        url.includes('/confirm-closure') ||
        url.includes('/reopen') ||
        url.startsWith('/employees/lookup') ||
        url.startsWith('/employees/match') ||
        url.startsWith('/employees/preview-coworker') ||
        url.includes('/public')
    );
};

// Request Interceptor: Attach Bearer JWT
apiClient.interceptors.request.use((config: InternalAxiosRequestConfig & { isPublic?: boolean }) => {
    const isPublic = config.isPublic ?? isPublicEndpoint(config.url);
    if (config.headers && !config.headers.Authorization) {
        if (!isPublic && inMemoryAccessToken) {
            config.headers.Authorization = `Bearer ${inMemoryAccessToken}`;
        } else if (inMemoryEmployeeToken) {
            config.headers.Authorization = `Bearer ${inMemoryEmployeeToken}`;
        }
    }
    if ((isPublic || !inMemoryAccessToken) && config.headers && inMemoryMatchToken && !config.headers['X-Match-Token']) {
        config.headers['X-Match-Token'] = inMemoryMatchToken;
    }
    const sessionId = getOrCreateKioskSessionId();
    if (sessionId && config.headers && !config.headers['X-Kiosk-Session-ID']) {
        config.headers['X-Kiosk-Session-ID'] = sessionId;
    }
    return config;
});

// Response Interceptor: Silent 401 Refresh Queue
let isRefreshing = false;
let failedQueue: Array<{
    resolve: (value?: unknown) => void;
    reject: (reason?: unknown) => void;
}> = [];

const processQueue = (error: AxiosError | null) => {
    failedQueue.forEach((prom) => {
        if (error) {
            prom.reject(error);
        } else {
            prom.resolve();
        }
    });
    failedQueue = [];
};

apiClient.interceptors.response.use(
    (response) => response,
    async (error: AxiosError) => {
        const originalRequest = error.config as (InternalAxiosRequestConfig & { _retry?: boolean; isPublic?: boolean }) | undefined;

        if (!originalRequest) {
            return Promise.reject(error);
        }

        const isPublic = originalRequest.isPublic || isPublicEndpoint(originalRequest.url);

        // Public requests or comment polls never trigger staff refresh on 401
        if (
            error.response?.status === 401 && 
            !originalRequest._retry && 
            !originalRequest.url?.includes('/auth/') &&
            !originalRequest.url?.includes('/comments') &&
            !isPublic
        ) {
            if (!inMemoryAccessToken) {
                return Promise.reject(error);
            }

            if (isRefreshing) {
                return new Promise((resolve, reject) => {
                    failedQueue.push({ resolve, reject });
                })
                    .then(() => {
                        if (originalRequest.headers && inMemoryAccessToken) {
                            originalRequest.headers.Authorization = `Bearer ${inMemoryAccessToken}`;
                        }
                        return apiClient(originalRequest);
                    })
                    .catch((err) => Promise.reject(err));
            }

            originalRequest._retry = true;
            isRefreshing = true;

            try {
                const { data } = await axios.post<{ access_token: string }>(
                    `${BASE_URL}/auth/refresh`,
                    {},
                    { withCredentials: true }
                );
                setAccessToken(data.access_token);
                if (originalRequest.headers) {
                    originalRequest.headers.Authorization = `Bearer ${data.access_token}`;
                }
                processQueue(null);
                return apiClient(originalRequest);
            } catch (refreshError) {
                processQueue(refreshError as AxiosError);
                setAccessToken(null);
                if (typeof window !== 'undefined') {
                    window.dispatchEvent(new CustomEvent('tiketa:session-expired'));
                }
                return Promise.reject(refreshError);
            } finally {
                isRefreshing = false;
            }
    }

        return Promise.reject(error);
    }
);

// --- Typed Endpoints & Contracts ---

export interface EmployeeLookupResult {
    id: string;
    employee_id: string;
    full_name: string;
    email: string | null;
    company_id: string;
    company_name: string;
    location_id: string;
    location_name: string;
    department_id: string;
    department_name: string;
    is_active: boolean;
}

export interface EmployeeScopeOut {
    employee_id: string;
    full_name: string;
    company_id: string;
    company_name: string;
    location_id: string;
    location_name: string;
    department_id: string;
    department_name: string;
}

export interface EmployeeMatchOut {
    matched?: boolean;
    status?: string;
    match_token: string;
    employee: EmployeeScopeOut;
}

export interface CoworkerPreviewOut {
    found: boolean;
    employee_id: string;
    employee: EmployeeScopeOut;
}

export interface LocationObservationInput {
    latitude: number;
    longitude: number;
    accuracy?: number | null;
    session_id?: string | null;
    captured_at?: string | null;
}

export interface LocationObservationOut {
    observation_id: string;
    status: string;
}

export interface PublicTicketResponse {
    ticket_code: string;
    status: string;
    created_at: string;
}

export interface PublicSubmitTicketResponse extends PublicTicketResponse {
    id?: string;
    requester_name?: string | null;
    reporter_name?: string | null;
    employee_id_number?: string | null;
    company_name?: string | null;
    location_name?: string | null;
    department_name?: string | null;
    site_location?: string | null;
    task_name?: string | null;
}

export interface StaffTicketResponse extends PublicTicketResponse {
    id: string;
    company_id: string;
    location_id: string;
    department_id: string;
    site_location?: string | null;
    requester_name: string;
    employee_id_number?: string | null;
    task_code: string;
    description: string;
    diagnosis?: string | null;
    resolution_notes?: string | null;
    mode: SupportMode | null;
    month: string;
    date_started: string;
    date_finished: string | null;
    started_at?: string | null;
    resolved_at?: string | null;
    time_started: string | null;
    time_finished: string | null;
    duration: string | number | null;
    status: TicketStatus;
    assigned_tech_id: string | null;
    technician_name?: string | null;
    collaborator_ids?: string[];
    user_confirmed_at: string | null;
    is_paused?: boolean;
    paused_at?: string | null;
    active_labor_minutes?: number | null;
    active_minutes?: number | null;
    elapsed_minutes?: number | null;
    auto_close_at?: string | null;
    closure_deadline_at?: string | null;
    closure_reason?: string | null;
    auto_closed_at?: string | null;
    confirmed_by?: string | null;
    confirmed_by_employee_id?: string | null;
    confirmed_by_name?: string | null;
    confirmed_via_delegation_id?: string | null;
    scheduled_date?: string | null;
    visit_completed_at?: string | null;
    asset_id?: string | null;
    service_cost?: string | number | null;
    requester_id?: string | null;
    reporter_employee_id?: string | null;
    reporter_name?: string | null;
    parent_category_code?: string | null;
    resolved_risk?: RiskLevel | null;
    risk_source?: RiskSource | 'override' | null;
    risk_overridden_by_id?: string | null;
    risk_overridden_at?: string | null;
    claimed_at?: string | null;
    closed_at?: string | null;
    repair_started_at?: string | null;
    active_labor_seconds?: number | null;
    current_interval_started_at?: string | null;
    notification_status?: 'sent' | 'skipped_no_email' | 'delivery_failed' | null;
}

export interface RequesterItem {
    id: string;
    requester_type: 'employee' | 'nonemployee';
    employee_record_id?: string | null;
    external_ref?: string | null;
    full_name: string;
    email?: string | null;
    company_id: string;
    location_id: string;
    department_id: string;
    is_active: boolean;
    is_id_pending?: boolean;
}

export interface PastJobLogInput {
    employee_id?: string | null;
    requester_id?: string | null;
    requester_name?: string | null;
    location_id?: string | null;
    department_id?: string | null;
    site_location?: string | null;
    task_code?: string | null;
    subcategory_code?: string | null;
    mode?: SupportMode | null;
    assigned_tech_id?: string | null;
    date_started?: string | null;
    time_started?: string | null;
    date_finished?: string | null;
    time_finished?: string | null;
    description?: string;
    resolution_notes?: string | null;
}

export interface NonEmployeeRequesterCreateInput {
    full_name: string;
    email?: string | null;
    external_ref?: string | null;
    is_id_pending?: boolean;
    company_id: string;
    location_id: string;
    department_id: string;
}

export interface TicketCommentItem {
    id: string;
    ticket_id?: string;
    user_id?: string | null;
    author_name?: string | null;
    author_role?: string | null;
    sender_name?: string;
    sender_role?: 'employee' | 'it';
    body: string;
    is_internal: boolean;
    created_at: string;
}

export interface TicketVerifyAccessOut {
    access_token: string;
    ticket: StaffTicketResponse;
    can_close: boolean;
    can_reopen: boolean;
}

export interface TicketDelegationCreate {
    delegate_employee_id?: string;
    delegate_employee_number?: string;
    delegate_requester_id?: string;
    delegate_external_ref?: string;
    can_track?: boolean;
    can_confirm?: boolean;
    expires_at?: string | null;
}

export interface TicketDelegationOut {
    id: string;
    ticket_id: string;
    requester_id?: string | null;
    delegate_employee_id: string | null;
    delegate_employee_number?: string | null;
    delegate_requester_id?: string | null;
    delegate_external_ref?: string | null;
    delegate_type?: 'employee' | 'nonemployee';
    delegate_name?: string | null;
    can_track: boolean;
    can_confirm: boolean;
    expires_at?: string | null;
    revoked_at?: string | null;
    granted_by_user_id?: string | null;
    granted_by_employee_id?: string | null;
    created_at: string;
}

export interface ReissueVerificationOut {
    ticket_code?: string;
    status?: string;
    closure_token?: string;
    closure_url: string | null;
    expires_in_hours?: number;
    notification_status?: 'sent' | 'skipped_no_email' | 'delivery_failed' | null;
}

export const authApi = {
    login: async (credentials: { username: string; password: string }) => {
    const res = await apiClient.post('/auth/login', credentials);
    return res.data;
    },
    refresh: async () => {
    const res = await apiClient.post('/auth/refresh', {}, { timeout: 7000 });
    return res.data;
    },
    logout: async () => {
    const res = await apiClient.post('/auth/logout');
    return res.data;
    },
    getCurrentUser: async () => {
    const res = await apiClient.get('/auth/me');
    return res.data;
    },
    changePassword: async (payload: {
    current_password: string;
    new_password: string;
    confirm_password: string;
    }) => {
    const res = await apiClient.post('/auth/change-password', payload);
    return res.data;
    },
    requestEmailChange: async (payload: {
    current_password: string;
    new_email: string;
    }): Promise<{ message: string; verification_code?: string }> => {
    const res = await apiClient.post('/auth/change-email/request', payload);
    return res.data;
    },
    confirmEmailChange: async (payload: { code: string }) => {
    const res = await apiClient.post('/auth/change-email/confirm', payload);
    return res.data;
    },
    requestPasswordRecovery: async (payload: { identifier: string }) => {
    const res = await apiClient.post('/auth/password-recovery/request', payload);
    return res.data;
    },
    confirmPasswordRecovery: async (payload: {
    token: string;
    new_password: string;
    confirm_password: string;
    }) => {
    const res = await apiClient.post('/auth/password-recovery/confirm', payload);
    return res.data;
    },
};

export interface ServerDictionaryItem {
  id: string;
  code: string;
  name: string;
  address?: string;
  is_active?: boolean;
}

export interface ServerDictionaries {
  companies: ServerDictionaryItem[];
  locations: ServerDictionaryItem[];
  departments: ServerDictionaryItem[];
  tasks: ServerDictionaryItem[];
  location_departments: Array<{ location_id: string; department_id: string }>;
}

export interface TicketActivityEntry {
  id: string;
  ticket_id?: string;
  actor_id?: string | null;
  actor_name: string;
  actor_role?: string;
  event_type?: string;
  action?: string;
  changes?: Record<string, unknown> | Array<{ field: string; from?: string | null; to?: string | null }>;
  created_at: string;
}

export interface TicketActivityPage {
  total: number;
  offset?: number;
  limit?: number;
  page?: number;
  page_size?: number;
  has_more?: boolean;
  items: TicketActivityEntry[];
}

export interface AdminUserItem {
  id: string;
  username: string;
  email: string;
  full_name: string;
  role: StaffRole;
  staff_title?: string | null;
  status?: string;
  custom_permissions?: string[];
  effective_permissions?: string[];
  is_active: boolean;
}

export interface AdminEmployeeItem {
  id: string;
  employee_id: string;
  full_name: string;
  email: string | null;
  company_id: string;
  company_name: string;
  location_id: string;
  location_name: string;
  department_id: string;
  department_name: string;
  is_active: boolean;
}

export const directoryApi = {
  updateAdminUser: async (
    id: string,
    payload: Partial<AdminUserItem> & { password?: string }
  ): Promise<AdminUserItem> => {
    const res = await apiClient.patch<AdminUserItem>(`/admin/users/${id}`, payload);
    return res.data;
  },
  deactivateAdminUser: async (id: string): Promise<AdminUserItem> => {
    const res = await apiClient.patch<AdminUserItem>(`/admin/users/${id}`, { is_active: false });
    return res.data;
  },
  updateAdminEmployee: async (
    id: string,
    payload: Partial<AdminEmployeeItem>
  ): Promise<AdminEmployeeItem> => {
    const res = await apiClient.put<AdminEmployeeItem>(`/admin/employees/${id}`, payload);
    return res.data;
  },
  deactivateAdminEmployee: async (
    id: string,
    currentData?: Partial<AdminEmployeeItem>
  ): Promise<AdminEmployeeItem> => {
    const res = await apiClient.put<AdminEmployeeItem>(`/admin/employees/${id}`, {
      ...currentData,
      is_active: false,
    });
    return res.data;
  },
    lookupEmployee: async (query: string): Promise<EmployeeLookupResult> => {
    const token = getAccessToken();
    const res = await apiClient.get<EmployeeLookupResult>('/employees/lookup', {
        params: { q: query },
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
    return res.data;
    },
    matchEmployee: async (
    payload: { employee_id: string; email: string },
    sessionId?: string
    ): Promise<EmployeeMatchOut> => {
    const headers = sessionId ? { 'X-Kiosk-Session-ID': sessionId } : undefined;
    const res = await apiClient.post<EmployeeMatchOut>('/employees/match', payload, { headers });
    return res.data;
    },
    previewCoworker: async (
    payload: { employee_id: string; match_token: string },
    sessionId?: string
    ): Promise<CoworkerPreviewOut> => {
    const headers = sessionId ? { 'X-Kiosk-Session-ID': sessionId } : undefined;
    const res = await apiClient.post<CoworkerPreviewOut>('/employees/preview-coworker', payload, { headers });
    return res.data;
    },
    listRequesters: async (params?: {
    q?: string;
    requester_type?: 'employee' | 'nonemployee';
    missing_email?: boolean;
    offset?: number;
    limit?: number;
    }): Promise<RequesterItem[]> => {
    const res = await apiClient.get<RequesterItem[]>('/requesters', { params });
    return res.data;
    },
    registerNonEmployeeRequester: async (
    payload: NonEmployeeRequesterCreateInput
    ): Promise<RequesterItem> => {
    const res = await apiClient.post<RequesterItem>('/requesters/nonemployees', payload);
    return res.data;
    },
    getIncompleteSummary: async (): Promise<IncompleteSummaryOut> => {
    const res = await apiClient.get<IncompleteSummaryOut>('/directory/incomplete-summary');
    return res.data;
    },
    listIncompleteEmails: async (params?: {
    kind?: 'all' | 'employee' | 'nonemployee';
    q?: string;
    offset?: number;
    limit?: number;
    }): Promise<IncompleteEmailRecordOut[]> => {
    const res = await apiClient.get<IncompleteEmailRecordOut[]>('/directory/incomplete-emails', { params });
    return res.data;
    },
    completeEmail: async (payload: CompleteEmailInput): Promise<IncompleteEmailRecordOut> => {
    const res = await apiClient.patch<IncompleteEmailRecordOut>('/directory/complete-email', payload);
    return res.data;
    },
    getStaffEmployees: async (params?: {
    offset?: number;
    limit?: number;
    missing_email?: boolean;
    is_active?: boolean;
    q?: string;
    }): Promise<EmployeeLookupResult[]> => {
    const res = await apiClient.get<EmployeeLookupResult[]>('/employees', { params });
    return res.data;
    },
    duplicateCheck: async (params: {
    full_name: string;
    location_id?: string;
    department_id?: string;
    }): Promise<DuplicateMatchItem[]> => {
    const res = await apiClient.get<DuplicateMatchItem[]>('/directory/duplicate-check', { params });
    return res.data;
    },
    autoCreateUnlinked: async (): Promise<AutoCreateUnlinkedOut> => {
    const res = await apiClient.post<AutoCreateUnlinkedOut>('/directory/auto-create-unlinked');
    return res.data;
    },
    listDuplicateCandidates: async (limit = 100): Promise<DuplicatePairOut[]> => {
    const res = await apiClient.get<DuplicatePairOut[]>('/directory/duplicate-candidates', {
        params: { limit },
    });
    return res.data;
    },
    mergeRequesters: async (payload: MergeRequestersInput): Promise<MergeRequestersOut> => {
    const res = await apiClient.post<MergeRequestersOut>('/directory/merge-requesters', payload);
    return res.data;
    },
    listMergeLogs: async (params?: {
    q?: string;
    offset?: number;
    limit?: number;
    }): Promise<RequesterMergeLogItem[]> => {
    const res = await apiClient.get<RequesterMergeLogItem[]>('/directory/merge-logs', { params });
    return res.data;
    },
};

export interface DuplicateMatchItem {
    kind: 'employee' | 'nonemployee';
    record_id: string;
    requester_id?: string | null;
    identifier?: string | null;
    full_name: string;
    company_name: string;
    location_name: string;
    department_name: string;
    match_reason: string;
    score: number;
    is_id_pending?: boolean;
}

export interface AutoCreateUnlinkedOut {
    created_requesters: number;
    linked_to_existing: number;
    linked_tickets: number;
    skipped_placeholders: number;
    skipped_ambiguous: number;
    duplicate_candidates_found: number;
}

export interface DuplicateCandidateParty {
    requester_id: string;
    requester_type: 'employee' | 'nonemployee';
    identifier?: string | null;
    full_name: string;
    email?: string | null;
    company_id: string;
    location_id: string;
    department_id: string;
    company_name: string;
    location_name: string;
    department_name: string;
    is_id_pending: boolean;
    ticket_count: number;
}

export interface DuplicatePairOut {
    source: DuplicateCandidateParty;
    target: DuplicateCandidateParty;
    reason: string;
    score: number;
    can_swap: boolean;
}

export interface MergeRequestersInput {
    source_requester_id: string;
    target_requester_id: string;
}

export interface MergeRequestersOut {
    target: RequesterItem;
    merged_tickets: number;
    merged_assets: number;
    merged_delegations: number;
    merged_past_jobs: number;
}

export interface RequesterMergeLogItem {
    id: string;
    source_requester_id?: string | null;
    source_identifier?: string | null;
    source_full_name: string;
    target_requester_id?: string | null;
    target_identifier?: string | null;
    target_full_name: string;
    merged_tickets: number;
    merged_assets: number;
    merged_delegations: number;
    merged_past_jobs: number;
    email_recovered: boolean;
    merged_by_id?: string | null;
    merged_by_name: string;
    created_at: string;
}

export interface IncompleteSummaryOut {
    missing_email_employees: number;
    missing_email_requesters: number;
    unlinked_tickets: number;
    unpromoted_nonemployees: number;
}

export interface IncompleteEmailRecordOut {
    kind: 'employee' | 'nonemployee';
    record_id: string;
    identifier?: string | null;
    full_name: string;
    company_name: string;
    location_name: string;
    department_name: string;
}

export interface CompleteEmailInput {
    kind: 'employee' | 'nonemployee';
    record_id: string;
    email: string;
}

export interface LinkTicketRequesterInput {
    ticket_id: string;
    target_kind: 'employee' | 'requester';
    target_id: string;
    batch_matching_scope?: boolean;
}

export interface LinkTicketRequesterOut {
    linked_count: number;
    ticket_ids: string[];
    requester_id: string;
    employee_id?: string | null;
    requester_name: string;
}

export interface ReassignTicketRequesterInput {
    target_kind: 'employee' | 'requester';
    target_id: string;
    replace_reporter?: boolean;
    grant_reporter_confirm?: boolean;
}

export interface LocationDepartmentSummary {
    id: string;
    code: string;
    name: string;
    active_tickets_count: number;
}

export interface HubSummaryOut {
    id: string;
    code: string;
    name: string;
    open_count: number;
    in_progress_count: number;
    resolved_count: number;
    closed_this_month_count: number;
    total_active_count: number;
    top_issue_task_code: string | null;
    top_issue_task_name: string | null;
    top_issue_count: number;
    top_issue_window: string;
    departments: LocationDepartmentSummary[];
}

export const locationApi = {
    recordObservation: async (
    payload: LocationObservationInput,
    sessionId?: string
    ): Promise<LocationObservationOut> => {
    const headers = sessionId ? { 'X-Kiosk-Session-ID': sessionId } : undefined;
    const res = await apiClient.post<LocationObservationOut>('/locations/observations', payload, { headers });
    return res.data;
    },
    getHubSummaries: async (): Promise<HubSummaryOut[]> => {
    const res = await apiClient.get<HubSummaryOut[]>('/locations/hub-summaries');
    return res.data;
    },
};

export const ticketsApi = {
    submitPublicTicket: async (payload: {
    employee_id?: string;
    actual_requester_employee_id?: string | null;
    task_code: string;
    reported_issue_code?: string;
    description: string;
    site_location?: string | null;
    match_token: string;
    observation_id?: string | null;
    }, sessionId?: string): Promise<PublicSubmitTicketResponse> => {
    const headers = sessionId ? { 'X-Kiosk-Session-ID': sessionId } : undefined;
    const res = await apiClient.post<PublicSubmitTicketResponse>('/tickets/submit', payload, { headers });
    return res.data;
    },
    trackTicket: async (code: string) => {
    const res = await apiClient.get(`/tickets/track/${code}`);
    return res.data;
    },
    getQueue: async (params?: {
    status?: string;
    technician_id?: string;
    offset?: number;
    limit?: number;
    location_id?: string;
    order?: 'asc' | 'desc';
    risk?: RiskLevel;
    q?: string;
    unlinked_only?: boolean;
    }) => {
    const res = await apiClient.get<StaffTicketResponse[]>('/tickets', { params });
    return res.data;
    },
    getHistory: async (params?: {
    technician_id?: string;
    location_id?: string;
    status?: string;
    offset?: number;
    limit?: number;
    order?: 'asc' | 'desc';
    risk?: RiskLevel;
    q?: string;
    unlinked_only?: boolean;
    }) => {
    const res = await apiClient.get<StaffTicketResponse[]>('/tickets/history', {
    params: { status: 'ALL', ...params },
    });
    return res.data;
    },
    linkRequester: async (
    payload: LinkTicketRequesterInput
    ): Promise<LinkTicketRequesterOut> => {
    const res = await apiClient.post<LinkTicketRequesterOut>('/tickets/link-requester', payload);
    return res.data;
    },
    reassignRequester: async (
    ticketId: string,
    payload: ReassignTicketRequesterInput
    ): Promise<StaffTicketResponse> => {
    const res = await apiClient.patch<StaffTicketResponse>(
        `/tickets/${ticketId}/requester`,
        payload
    );
    return res.data;
    },
    getTicket: async (ticketId: string): Promise<StaffTicketResponse> => {
    const res = await apiClient.get<StaffTicketResponse>(`/tickets/${ticketId}`);
    return res.data;
    },
    claimTicket: async (ticketId: string) => {
    const res = await apiClient.patch(`/tickets/${ticketId}/claim`);
    return res.data;
    },
    assignTicket: async (
    ticketId: string,
    technicianId: string,
    scheduledDate?: string | null
    ) => {
    const res = await apiClient.patch(`/tickets/${ticketId}/assign`, {
        technician_id: technicianId,
        ...(scheduledDate ? { scheduled_date: scheduledDate } : {}),
    });
    return res.data;
    },
    updateStatus: async (
    ticketId: string,
    payload: { status: 'PROG' | 'RESL' | 'CLSD'; mode?: 'REM' | 'SITE'; task_code?: string }
    ) => {
    const res = await apiClient.patch(`/tickets/${ticketId}/status`, payload);
    return res.data;
    },
        updateServiceRecord: async (
        ticketId: string,
        payload: {
        task_code?: string;
        diagnosis?: string;
        resolution_notes?: string;
        description?: string;
        mode?: SupportMode;
        assigned_tech_id?: string;
        collaborator_ids?: string[];
        date_started?: string;
        time_started?: string;
        date_finished?: string;
        time_finished?: string;
        active_labor_seconds?: number;
        company_id?: string;
        location_id?: string;
        department_id?: string;
        site_location?: string | null;
        requester_name?: string;
        asset_id?: string | null;
        service_cost?: number | string | null;
        resolved_risk?: RiskLevel | null;
        }
    ) => {
        const res = await apiClient.patch(`/tickets/${ticketId}/service-record`, payload);
        return res.data;
    },
    quickIntake: async (payload: {
    employee_id?: string | null;
    requester_id?: string | null;
    reporter_employee_id?: string | null;
    location_id?: string | null;
    department_id?: string | null;
    site_location?: string | null;
    task_code: string;
    description: string;
    mode: SupportMode;
    }): Promise<StaffTicketResponse> => {
    const res = await apiClient.post<StaffTicketResponse>('/tickets/quick-intake', payload);
    return res.data;
    },
    createPastJobLog: async (payload: PastJobLogInput): Promise<StaffTicketResponse> => {
    const res = await apiClient.post<StaffTicketResponse>('/tickets/past-job', payload);
    return res.data;
    },
    getComments: async (ticketId: string) => {
    const res = await apiClient.get<TicketCommentItem[]>(`/tickets/${ticketId}/comments`);
    return res.data;
    },
    getTicketActivity: async (
    ticketId: string,
    params?: { offset?: number; limit?: number }
    ): Promise<TicketActivityPage> => {
    const res = await apiClient.get<TicketActivityPage>(`/tickets/${ticketId}/activity`, { params });
    return res.data;
    },
    pauseTicketWork: async (
    ticketId: string,
    reason?: string
    ): Promise<StaffTicketResponse> => {
    const res = await apiClient.post<StaffTicketResponse>(`/tickets/${ticketId}/pause`, reason ? { reason } : {});
    return res.data;
    },
    startRepair: async (ticketId: string): Promise<StaffTicketResponse> => {
    const res = await apiClient.post<StaffTicketResponse>(`/tickets/${ticketId}/start-repair`, {});
    return res.data;
    },
    resumeTicketWork: async (ticketId: string): Promise<StaffTicketResponse> => {
    const res = await apiClient.post<StaffTicketResponse>(`/tickets/${ticketId}/resume`, {});
    return res.data;
    },
    addComment: async (
    ticketId: string,
    payload: { body: string; is_internal?: boolean }
    ) => {
    const res = await apiClient.post<TicketCommentItem>(`/tickets/${ticketId}/comments`, {
        body: payload.body,
        is_internal: payload.is_internal ?? false,
    });
    return res.data;
    },
    verifyAccess: async (
    codeOrId: string,
    payload?: { employee_id?: string; email?: string; token?: string; match_token?: string }
    ): Promise<TicketVerifyAccessOut> => {
    const res = await apiClient.post<TicketVerifyAccessOut>(
        `/tickets/${codeOrId}/verify-access`,
        payload || {}
    );
    return res.data;
    },
    reissueVerification: async (ticketId: string): Promise<ReissueVerificationOut> => {
    const res = await apiClient.post<ReissueVerificationOut>(
        `/tickets/${ticketId}/reissue-verification`
    );
    return res.data;
    },
    getMyTickets: async (matchToken?: string | null): Promise<StaffTicketResponse[]> => {
    const headers = buildKioskMatchHeaders(matchToken);
    const res = await apiClient.get<StaffTicketResponse[]>('/tickets/my-tickets', {
        headers,
    });
    return res.data;
    },
    listDelegations: async (
    ticketId: string,
    matchToken?: string | null
    ): Promise<TicketDelegationOut[]> => {
    const headers = buildKioskMatchHeaders(matchToken);
    const res = await apiClient.get<TicketDelegationOut[]>(`/tickets/${ticketId}/delegations`, {
        headers,
    });
    return res.data;
    },
    grantDelegation: async (
    ticketId: string,
    payload: TicketDelegationCreate,
    matchToken?: string | null
    ): Promise<TicketDelegationOut> => {
    const headers = buildKioskMatchHeaders(matchToken);
    const res = await apiClient.post<TicketDelegationOut>(
        `/tickets/${ticketId}/delegations`,
        payload,
        { headers }
    );
    return res.data;
    },
    revokeDelegation: async (
    ticketId: string,
    delegationId: string,
    matchToken?: string | null
    ): Promise<TicketDelegationOut> => {
    const headers = buildKioskMatchHeaders(matchToken);
    const res = await apiClient.delete<TicketDelegationOut>(
        `/tickets/${ticketId}/delegations/${delegationId}`,
        { headers }
    );
    return res.data;
    },
    confirmClosure: async (
    ticketId: string,
    payload?: { token?: string; remarks?: string }
    ): Promise<StaffTicketResponse> => {
    const res = await apiClient.post<StaffTicketResponse>(
        `/tickets/${ticketId}/confirm-closure`,
        payload || {}
    );
    return res.data;
    },
    reopenTicket: async (
    ticketId: string,
    payload: { reason: string; token?: string },
    options?: { isPublic?: boolean }
    ): Promise<StaffTicketResponse> => {
    const res = await apiClient.post<StaffTicketResponse>(
        `/tickets/${ticketId}/reopen`,
        payload,
        options ? ({ isPublic: options.isPublic } as any) : undefined
    );
    return res.data;
    },
    downloadJobLogsXLSX: async (
    paramsOrSignal?: { date_from?: string; date_to?: string } | AbortSignal,
    maybeSignal?: AbortSignal
    ) => {
    const isSignal = paramsOrSignal instanceof AbortSignal;
    const params = isSignal ? undefined : paramsOrSignal;
    const signal = isSignal ? paramsOrSignal : maybeSignal;
    const res = await apiClient.get('/tickets/job-logs/export', {
        params,
        responseType: 'blob',
        signal,
    });
    return res.data;
    },
};

export type AssetStatus = 'active' | 'maintenance' | 'retired';

export interface AssetOut {
    id: string;
    asset_tag: string;
    serial_number?: string | null;
    name: string;
    asset_type: string;
    manufacturer?: string | null;
    model?: string | null;
    company_id: string;
    company_name?: string | null;
    location_id: string;
    location_name?: string | null;
    department_id: string;
    department_name?: string | null;
    assigned_requester_id?: string | null;
    assigned_requester_name?: string | null;
    acquired_at?: string | null;
    acquisition_cost?: string | number | null;
    warranty_expires_at?: string | null;
    status: AssetStatus;
    is_active: boolean;
    created_at: string;
    updated_at: string;
}

export interface AssetCreateInput {
    asset_tag: string;
    serial_number?: string | null;
    name: string;
    asset_type: string;
    manufacturer?: string | null;
    model?: string | null;
    company_id: string;
    location_id: string;
    department_id: string;
    assigned_requester_id?: string | null;
    acquired_at?: string | null;
    acquisition_cost?: number | string | null;
    warranty_expires_at?: string | null;
    status?: AssetStatus;
}

export type AssetUpdateInput = Partial<AssetCreateInput> & { is_active?: boolean };

export interface AssetServiceRecordOut {
    ticket_id: string;
    ticket_code: string;
    task_code: string;
    reported_issue_code?: string | null;
    status: string;
    mode?: string | null;
    date_started: string;
    date_finished?: string | null;
    duration?: string | number | null;
    service_cost?: string | number | null;
    requester_name: string;
    technician_name?: string | null;
    created_at: string;
}

export interface AssetServiceHistoryOut {
    asset: AssetOut;
    total_tickets: number;
    completed_tickets: number;
    known_cost_ticket_count: number;
    total_known_service_cost?: string | number | null;
    total_labor_hours?: string | number | null;
    offset: number;
    limit: number;
    items: AssetServiceRecordOut[];
}

export const assetsApi = {
    list: async (
    params?: {
        q?: string;
        company_id?: string;
        location_id?: string;
        department_id?: string;
        asset_type?: string;
        status?: AssetStatus;
        include_inactive?: boolean;
        offset?: number;
        limit?: number;
    },
    signal?: AbortSignal
    ): Promise<AssetOut[]> => {
    const res = await apiClient.get<AssetOut[]>('/assets', { params, signal });
    return res.data;
    },
    create: async (payload: AssetCreateInput): Promise<AssetOut> => {
    const res = await apiClient.post<AssetOut>('/assets', payload);
    return res.data;
    },
    get: async (assetId: string): Promise<AssetOut> => {
    const res = await apiClient.get<AssetOut>(`/assets/${assetId}`);
    return res.data;
    },
    update: async (assetId: string, payload: AssetUpdateInput): Promise<AssetOut> => {
    const res = await apiClient.patch<AssetOut>(`/assets/${assetId}`, payload);
    return res.data;
    },
    getHistory: async (
    assetId: string,
    params?: { offset?: number; limit?: number },
    signal?: AbortSignal
    ): Promise<AssetServiceHistoryOut> => {
    const res = await apiClient.get<AssetServiceHistoryOut>(`/assets/${assetId}/history`, {
        params,
        signal,
    });
    return res.data;
    },
};

export type RiskLevel = 'Low' | 'Medium' | 'High' | 'Critical';
export type RiskSource = 'explicit' | 'inherited' | 'missing';

export interface CategoryOut {
    code: string;
    name: string;
    parent_code?: string | null;
    default_risk?: RiskLevel | null;
    effective_risk?: RiskLevel | null;
    risk_source: RiskSource;
    is_active: boolean;
    created_at: string;
    updated_at: string;
}

export interface CategoryTreeNodeOut extends CategoryOut {
    children: CategoryOut[];
}

export interface CategoryCreateInput {
    code: string;
    name: string;
    parent_code?: string | null;
    default_risk?: RiskLevel | null;
}

export interface CategoryUpdateInput {
    name?: string;
    parent_code?: string | null;
    default_risk?: RiskLevel | null;
    is_active?: boolean;
}

export interface CategoryEventOut {
    id: string;
    category_code: string;
    actor_id?: string | null;
    actor_name: string;
    actor_role: string;
    event_type: string;
    changes: Record<string, unknown>;
    created_at: string;
}

export const categoriesApi = {
    listPublic: async (): Promise<CategoryTreeNodeOut[]> => {
    const res = await apiClient.get<CategoryTreeNodeOut[]>('/categories/public');
    return res.data;
    },
    getTree: async (includeInactive = false): Promise<CategoryTreeNodeOut[]> => {
    const res = await apiClient.get<CategoryTreeNodeOut[]>('/categories/tree', {
        params: { include_inactive: includeInactive },
    });
    return res.data;
    },
    list: async (params?: {
    include_inactive?: boolean;
    parent_code?: string;
    top_level_only?: boolean;
    }): Promise<CategoryOut[]> => {
    const res = await apiClient.get<CategoryOut[]>('/categories', { params });
    return res.data;
    },
    create: async (payload: CategoryCreateInput): Promise<CategoryOut> => {
    const res = await apiClient.post<CategoryOut>('/categories', payload);
    return res.data;
    },
    update: async (code: string, payload: CategoryUpdateInput): Promise<CategoryOut> => {
    const res = await apiClient.patch<CategoryOut>(`/categories/${encodeURIComponent(code)}`, payload);
    return res.data;
    },
    getAudit: async (
    code: string,
    params?: { offset?: number; limit?: number }
    ): Promise<CategoryEventOut[]> => {
    const res = await apiClient.get<CategoryEventOut[]>(
        `/categories/${encodeURIComponent(code)}/audit`,
        { params }
    );
    return res.data;
    },
};

export interface ReportKPIs {
    total_tickets: number;
    active_tickets: number;
    completed: number;
    overdue_backlog: number;
    avg_labor_minutes: number | null;
    same_day_resolution_pct: number | null;
    sla_compliance_pct: number | null;
}

export interface ChronicLocationDepartmentGroup {
    company_id: string;
    company: string;
    location_id: string;
    location: string;
    department_id: string;
    department: string;
    total_tickets: number;
    repeat_incidents: number;
    completed_tickets: number;
    dominant_task: string;
    remote_resolution_pct: number | null;
}

export interface ChronicRequesterPersonOut {
    identity_key: string;
    identity_kind: 'employee' | 'nonemployee' | 'legacy_unverified';
    is_verified_identity: boolean;
    requester_id?: string | null;
    employee_id?: string | null;
    requester_name: string;
    total_tickets: number;
    repeat_incidents: number;
    dominant_task: string;
    remote_resolution_pct: number | null;
    training_suggestion: string;
    location_departments: ChronicLocationDepartmentGroup[];
}

export interface ChronicRequesterDrilldownResponse {
    date_from: string;
    date_to: string;
    all_time: boolean;
    threshold: number;
    total: number;
    offset: number;
    limit: number;
    reconciled_total_tickets: number;
    items: ChronicRequesterPersonOut[];
}

export interface ChronicRequesterTicketItem {
    id: string;
    ticket_code: string;
    task_code: string;
    status: string;
    mode?: string | null;
    date_started: string;
    date_finished?: string | null;
    duration?: string | number | null;
    company_id: string;
    company: string;
    location_id: string;
    location: string;
    department_id: string;
    department: string;
    requester_id?: string | null;
    employee_id?: string | null;
    requester_name: string;
    reporter_name?: string | null;
    technician?: string | null;
    confirmed_by_name?: string | null;
    closure_reason?: string | null;
    created_at: string;
}

export interface ChronicRequesterTicketPage {
    identity_key: string;
    date_from: string;
    date_to: string;
    all_time: boolean;
    threshold: number;
    total: number;
    offset: number;
    limit: number;
    items: ChronicRequesterTicketItem[];
}

export interface AssetServiceAgeItemOut {
    asset_id: string;
    asset_tag: string;
    serial_number?: string | null;
    name: string;
    asset_type: string;
    status: AssetStatus;
    company_id: string;
    company_name?: string | null;
    location_id: string;
    location_name?: string | null;
    department_id: string;
    department_name?: string | null;
    acquired_at?: string | null;
    age_known: boolean;
    age_days?: number | null;
    age_months?: number | null;
    acquisition_cost?: string | number | null;
    ticket_count: number;
    completed_ticket_count: number;
    known_labor_hours?: string | number | null;
    known_service_cost?: string | number | null;
    known_cost_ticket_count: number;
    missing_cost_ticket_count: number;
    first_service_date?: string | null;
    last_service_date?: string | null;
    data_gaps: string[];
}

export interface AssetServiceAgeSummaryOut {
    total_assets: number;
    assets_with_known_age: number;
    assets_with_unknown_age: number;
    assets_with_tickets: number;
    assets_without_tickets: number;
    assets_with_known_acquisition_cost: number;
    assets_with_unknown_acquisition_cost: number;
    total_tickets: number;
    total_completed_tickets: number;
    unlinked_tickets_in_window: number;
    total_known_labor_hours?: string | number | null;
    total_known_service_cost?: string | number | null;
    known_service_cost_tickets: number;
    missing_service_cost_tickets: number;
}

export interface AssetServiceAgeReportResponse {
    date_from: string;
    date_to: string;
    all_time: boolean;
    as_of: string;
    units: Record<string, string>;
    total: number;
    offset: number;
    limit: number;
    summary: AssetServiceAgeSummaryOut;
    items: AssetServiceAgeItemOut[];
}

export interface ClassificationSubcategoryRow {
    code: string;
    name: string;
    total_tickets: number;
    risk_breakdown: Record<string, number>;
}

export interface ClassificationCategoryRow {
    code: string;
    name: string;
    total_tickets: number;
    direct_parent_tickets: number;
    subcategory_tickets: number;
    risk_breakdown: Record<string, number>;
    subcategories: ClassificationSubcategoryRow[];
}

export interface ClassificationRiskReportResponse {
    date_from: string;
    date_to: string;
    all_time: boolean;
    total_tickets: number;
    overridden_tickets: number;
    risk_totals: Record<string, number>;
    categories: ClassificationCategoryRow[];
}

export const reportsApi = {
    getKPIs: async (params?: {
    date_from?: string;
    date_to?: string;
    company_id?: string;
    location_id?: string;
    department_id?: string;
    }): Promise<ReportKPIs> => {
    const res = await apiClient.get<ReportKPIs>('/reports/kpis', { params });
    return res.data;
    },
    getChronicRequestersDrilldown: async (
    params?: {
        date_from?: string;
        date_to?: string;
        all_time?: boolean;
        company_id?: string;
        location_id?: string;
        department_id?: string;
        min_tickets?: number;
        include_legacy?: boolean;
        offset?: number;
        limit?: number;
    },
    signal?: AbortSignal
    ): Promise<ChronicRequesterDrilldownResponse> => {
    const res = await apiClient.get<ChronicRequesterDrilldownResponse>(
        '/reports/chronic-requestors/drilldown',
        { params, signal }
    );
    return res.data;
    },
    getChronicRequesterTickets: async (
    params: {
        identity_key: string;
        date_from?: string;
        date_to?: string;
        all_time?: boolean;
        company_id?: string;
        location_id?: string;
        department_id?: string;
        group_company_id?: string;
        group_location_id?: string;
        group_department_id?: string;
        min_tickets?: number;
        offset?: number;
        limit?: number;
    },
    signal?: AbortSignal
    ): Promise<ChronicRequesterTicketPage> => {
    const res = await apiClient.get<ChronicRequesterTicketPage>(
        '/reports/chronic-requestors/tickets',
        { params, signal }
    );
    return res.data;
    },
    getAssetServiceAgeReport: async (
    params?: {
        date_from?: string;
        date_to?: string;
        all_time?: boolean;
        company_id?: string;
        location_id?: string;
        department_id?: string;
        asset_type?: string;
        status?: AssetStatus;
        include_inactive?: boolean;
        include_unserviced?: boolean;
        offset?: number;
        limit?: number;
    },
    signal?: AbortSignal
    ): Promise<AssetServiceAgeReportResponse> => {
    const res = await apiClient.get<AssetServiceAgeReportResponse>(
        '/reports/asset-service-age',
        { params, signal }
    );
    return res.data;
    },
    getClassificationRiskReport: async (
    params?: {
        date_from?: string;
        date_to?: string;
        all_time?: boolean;
        company_id?: string;
        location_id?: string;
        department_id?: string;
        risk?: RiskLevel | 'unknown';
        category_code?: string;
    },
    signal?: AbortSignal
    ): Promise<ClassificationRiskReportResponse> => {
    const res = await apiClient.get<ClassificationRiskReportResponse>(
        '/reports/classification-risk',
        { params, signal }
    );
    return res.data;
    },
    getReport: async (
    reportName: string,
    params?: {
        date_from?: string;
        date_to?: string;
        company_id?: string;
        location_id?: string;
        department_id?: string;
    },
    signal?: AbortSignal
    ) => {
    const res = await apiClient.get<{ date_from: string; date_to: string; rows: any[] }>(
        `/reports/${reportName}`,
        { params: { ...params, format: 'json' }, signal }
    );
    return res.data;
    },
    downloadReportCSV: async (
    reportName: string,
    params?: {
        date_from?: string;
        date_to?: string;
        company_id?: string;
        location_id?: string;
        department_id?: string;
    },
    signal?: AbortSignal
    ) => {
    const res = await apiClient.get(`/reports/${reportName}`, {
        params: { ...params, format: 'csv' },
        responseType: 'blob',
        signal,
    });
    return res.data;
    },
    downloadReportXLSX: async (
    reportName: string,
    params?: {
        date_from?: string;
        date_to?: string;
        company_id?: string;
        location_id?: string;
        department_id?: string;
    },
    signal?: AbortSignal
    ) => {
    const res = await apiClient.get(`/reports/${reportName}`, {
        params: { ...params, format: 'xlsx' },
        responseType: 'blob',
        signal,
    });
    return res.data;
    },
};

export interface BackendUser {
    id: string;
    username: string;
    email: string;
    full_name: string;
    role: StaffRole;
    staff_title?: string | null;
    department?: string | null;
    status?: string;
    custom_permissions?: string[];
    is_active: boolean;
    location_id?: string | null;
    closed_repairs?: number;
    active_bench?: number;
    avatar_url?: string | null;
    avatar_updated_at?: string | null;
    token_version?: number;
    availability_status?: AvailabilityStatus;
    availability_note?: string | null;
    availability_updated_at?: string | null;
    availability_updated_by_id?: string | null;
    availability_updated_by_name?: string | null;
    created_at?: string;
    updated_at?: string;
}

export interface UserCreateInput {
    username: string;
    email: string;
    full_name: string;
    role: StaffRole;
    password: string;
}

export interface UserUpdateInput {
    full_name?: string | null;
    username?: string | null;
    email?: string | null;
    role?: StaffRole | null;
    staff_title?: string | null;
    department?: string | null;
    status?: string | null;
    custom_permissions?: string[] | null;
    location_id?: string | null;
    is_active?: boolean | null;
    password?: string | null;
    acting_admin_password?: string | null;
    confirm_password?: string | null;
}

export interface EmployeeCreateInput {
    employee_id: string;
    full_name: string;
    email?: string | null;
    company_id: string;
    location_id: string;
    department_id: string;
}

export interface EmployeeProfileRequestCreateInput {
    employee_id?: string | null;
    is_id_pending?: boolean;
    full_name: string;
    email?: string | null;
    company_id: string;
    location_id: string;
    department_id: string;
}

export interface PromoteRequesterInput {
    employee_id: string;
    full_name?: string | null;
    email?: string | null;
    company_id?: string | null;
    location_id?: string | null;
    department_id?: string | null;
}

export interface PromoteRequesterOut {
    requester: RequesterItem;
    employee_id_number: string;
    backfilled_tickets: number;
}

export interface DictionaryItem {
    id: string;
    code: string;
    name: string;
    address?: string;
    is_active?: boolean;
}

export interface DictionariesResponse {
    companies: DictionaryItem[];
    locations: DictionaryItem[];
    departments: DictionaryItem[];
    tasks: DictionaryItem[];
    location_departments: Array<{ location_id: string; department_id: string }>;
}

export const extractApiErrorMessage = (err: unknown, fallback: string): string => {
    if (err && typeof err === 'object' && 'response' in err) {
        const axiosErr = err as { response?: { data?: { detail?: unknown } } };
        const detail = axiosErr.response?.data?.detail;
        return readableError(detail, fallback);
    }
    if (err instanceof Error) {
        return err.message;
    }
    return fallback;
};

export const adminApi = {
    updateAdminUser: async (
        id: string,
        payload: Partial<AdminUserItem> & { password?: string }
    ): Promise<AdminUserItem> => {
        const res = await apiClient.patch<AdminUserItem>(`/admin/users/${id}`, payload);
        return res.data;
    },
    deactivateAdminUser: async (id: string): Promise<AdminUserItem> => {
        const res = await apiClient.patch<AdminUserItem>(`/admin/users/${id}`, { is_active: false });
        return res.data;
    },
    updateAdminEmployee: async (
        id: string,
        payload: Partial<AdminEmployeeItem>
    ): Promise<AdminEmployeeItem> => {
        const res = await apiClient.put<AdminEmployeeItem>(`/admin/employees/${id}`, payload);
        return res.data;
    },
    deactivateAdminEmployee: async (
        id: string,
        currentData?: Partial<AdminEmployeeItem>
    ): Promise<AdminEmployeeItem> => {
        const res = await apiClient.put<AdminEmployeeItem>(`/admin/employees/${id}`, {
            ...currentData,
            is_active: false,
        });
        return res.data;
    },
    getUsers: async (params?: { offset?: number; limit?: number }): Promise<BackendUser[]> => {
        const res = await apiClient.get<BackendUser[]>('/admin/users', { params });
        return res.data;
    },
    createUser: async (payload: UserCreateInput): Promise<BackendUser> => {
        const res = await apiClient.post<BackendUser>('/admin/users', payload);
        return res.data;
    },
    updateUser: async (userId: string, payload: UserUpdateInput): Promise<BackendUser> => {
        const res = await apiClient.patch<BackendUser>(`/admin/users/${userId}`, payload);
        return res.data;
    },
    resetUserPassword: async (
        userId: string,
        payload: {
            admin_current_password: string;
            new_password: string;
            confirm_password: string;
        }
    ): Promise<{ message: string }> => {
        const res = await apiClient.post<{ message: string }>(`/admin/users/${userId}/reset-password`, payload);
        return res.data;
    },
    unlockUserLogin: async (userId: string): Promise<{ cleared: number; username: string }> => {
        const res = await apiClient.post<{ cleared: number; username: string }>(`/admin/users/${userId}/unlock-login`);
        return res.data;
    },
    updateUsername: async (
        userId: string,
        payload: { username: string; acting_admin_password?: string }
    ): Promise<{ username: string; next_eligible_at: string | null }> => {
        const res = await apiClient.patch<{ username: string; next_eligible_at: string | null }>(`/admin/users/${userId}/username`, payload);
        return res.data;
    },
    getEmployees: async (params?: {
        offset?: number;
        limit?: number;
        missing_email?: boolean;
        q?: string;
    }): Promise<EmployeeLookupResult[]> => {
        const res = await apiClient.get<EmployeeLookupResult[]>('/admin/employees', { params });
        return res.data;
    },
    createEmployee: async (payload: EmployeeCreateInput): Promise<EmployeeLookupResult> => {
        const res = await apiClient.post<EmployeeLookupResult>('/admin/employees', payload);
        return res.data;
    },
    promoteRequester: async (
        requesterId: string,
        payload: PromoteRequesterInput
    ): Promise<PromoteRequesterOut> => {
        const res = await apiClient.post<PromoteRequesterOut>(
            `/admin/requesters/${requesterId}/promote`,
            payload
        );
        return res.data;
    },
    getDictionaries: async (includeInactive = false): Promise<DictionariesResponse> => {
        const res = await apiClient.get<DictionariesResponse>('/dictionaries', {
            params: includeInactive ? { include_inactive: true } : undefined,
        });
        return res.data;
    },
    createLocation: async (payload: {
        code: string;
        name: string;
        address?: string;
    }): Promise<ServerDictionaryItem> => {
        const res = await apiClient.post<ServerDictionaryItem>('/locations', payload);
        return res.data;
    },
    updateLocation: async (
        id: string,
        payload: { name?: string; address?: string; is_active?: boolean }
    ): Promise<ServerDictionaryItem> => {
        const res = await apiClient.patch<ServerDictionaryItem>(`/locations/${id}`, payload);
        return res.data;
    },
    createDepartment: async (payload: {
        code: string;
        name: string;
    }): Promise<ServerDictionaryItem> => {
        const res = await apiClient.post<ServerDictionaryItem>('/departments', payload);
        return res.data;
    },
    updateDepartment: async (
        id: string,
        payload: { name?: string; is_active?: boolean }
    ): Promise<ServerDictionaryItem> => {
        const res = await apiClient.patch<ServerDictionaryItem>(`/departments/${id}`, payload);
        return res.data;
    },
    createCompany: async (payload: {
        code: string;
        name: string;
    }): Promise<ServerDictionaryItem> => {
        const res = await apiClient.post<ServerDictionaryItem>('/admin/companies', payload);
        return res.data;
    },
    updateCompany: async (
        id: string,
        payload: { code?: string; name?: string; is_active?: boolean }
    ): Promise<ServerDictionaryItem> => {
        const res = await apiClient.patch<ServerDictionaryItem>(`/admin/companies/${id}`, payload);
        return res.data;
    },
    createLocationDepartment: async (payload: {
        location_id: string;
        department_id: string;
    }): Promise<{ location_id: string; department_id: string }> => {
        const res = await apiClient.post<{ location_id: string; department_id: string }>(
            '/admin/location-departments',
            payload
        );
        return res.data;
    },
};

export interface AccountRequestCreateInput {
    request_type?: 'create' | 'deactivate' | 'role_change';
    target_user_id?: string | null;
    username?: string;
    email?: string;
    full_name?: string;
    role?: StaffRole;
    location_id?: string | null;
    department?: string | null;
}

export interface AccountRequestApprovalResult {
    user: {
    id: string;
    username: string;
    email: string;
    full_name: string;
    role: string;
    is_active: boolean;
    };
    temporary_password: string | null;
}

export const accountRequestsApi = {
    list: async (): Promise<AccountRequest[]> => {
    const res = await apiClient.get<AccountRequest[]>('/account-requests');
    return res.data;
    },
    create: async (data: AccountRequestCreateInput): Promise<AccountRequest> => {
    const res = await apiClient.post<AccountRequest>('/account-requests', data);
    return res.data;
    },
    approve: async (id: string): Promise<AccountRequestApprovalResult> => {
    const res = await apiClient.post<AccountRequestApprovalResult>(`/account-requests/${id}/approve`);
    return res.data;
    },
    reject: async (id: string, reason: string): Promise<AccountRequest> => {
    const res = await apiClient.post<AccountRequest>(`/account-requests/${id}/reject`, {
        rejection_reason: reason,
    });
    return res.data;
    },
};

export interface PastJobRequestItem {
    id: string;
    employee_id?: string | null;
    requester_id?: string | null;
    requester_name?: string | null;
    location_id?: string | null;
    location_name: string;
    department_id?: string | null;
    department_name: string;
    site_location?: string | null;
    task_code?: string | null;
    task_name: string;
    subcategory_code?: string | null;
    mode?: SupportMode | null;
    assigned_tech_id?: string | null;
    technician_name?: string | null;
    date_started?: string | null;
    time_started?: string | null;
    date_finished?: string | null;
    time_finished?: string | null;
    description: string;
    resolution_notes?: string | null;
    status: 'pending' | 'approved' | 'rejected';
    rejection_reason?: string | null;
    submitted_by_id: string;
    submitter_name?: string | null;
    reviewed_by_id?: string | null;
    reviewer_name?: string | null;
    reviewed_at?: string | null;
    approved_ticket_id?: string | null;
    approved_ticket_code?: string | null;
    created_at: string;
}

export const pastJobRequestsApi = {
    list: async (status?: 'pending' | 'approved' | 'rejected'): Promise<PastJobRequestItem[]> => {
    const res = await apiClient.get<PastJobRequestItem[]>('/tickets/past-job-requests', {
        params: status ? { status } : undefined,
    });
    return res.data;
    },
    create: async (payload: PastJobLogInput): Promise<PastJobRequestItem> => {
    const res = await apiClient.post<PastJobRequestItem>('/tickets/past-job-requests', payload);
    return res.data;
    },
    approve: async (id: string): Promise<PastJobRequestItem> => {
    const res = await apiClient.post<PastJobRequestItem>(`/tickets/past-job-requests/${id}/approve`);
    return res.data;
    },
    reject: async (id: string, reason: string): Promise<PastJobRequestItem> => {
    const res = await apiClient.post<PastJobRequestItem>(`/tickets/past-job-requests/${id}/reject`, {
        rejection_reason: reason,
    });
    return res.data;
    },
};

export const employeeRequestsApi = {
    list: async (status?: 'pending' | 'approved' | 'rejected'): Promise<EmployeeProfileRequest[]> => {
    const res = await apiClient.get<EmployeeProfileRequest[]>('/employee-requests', {
        params: status ? { status } : undefined,
    });
    return res.data;
    },
    create: async (payload: EmployeeProfileRequestCreateInput): Promise<EmployeeProfileRequest> => {
    const res = await apiClient.post<EmployeeProfileRequest>('/employee-requests', payload);
    return res.data;
    },
    approve: async (id: string): Promise<EmployeeProfileRequest> => {
    const res = await apiClient.post<EmployeeProfileRequest>(`/employee-requests/${id}/approve`);
    return res.data;
    },
    reject: async (id: string, reason: string): Promise<EmployeeProfileRequest> => {
    const res = await apiClient.post<EmployeeProfileRequest>(`/employee-requests/${id}/reject`, {
        rejection_reason: reason,
    });
    return res.data;
    },
};


export const usersApi = {
    uploadSelfPhoto: async (file: File): Promise<{ avatar_url: string }> => {
        const formData = new FormData();
        formData.append('file', file);
        const res = await apiClient.put<{ avatar_url: string }>('/users/me/photo', formData, {
            headers: { 'Content-Type': 'multipart/form-data' },
        });
        return res.data;
    },
    removeSelfPhoto: async (): Promise<void> => {
        await apiClient.delete('/users/me/photo');
    },
    getStaffAvailability: async (): Promise<StaffAvailabilityItem[]> => {
        const res = await apiClient.get<StaffAvailabilityItem[]>('/users/availability');
        return res.data;
    },
    updateStaffAvailability: async (
        userId: string,
        payload: {
            availability_status: AvailabilityStatus;
            availability_note?: string | null;
            expected_updated_at?: string | null;
        }
    ): Promise<BackendUser> => {
        const res = await apiClient.patch<BackendUser>(`/users/${userId}/availability`, payload);
        return res.data;
    },
};

export const notificationsApi = {
    getVapidPublicKey: async (): Promise<{ enabled: boolean; public_key: string | null }> => {
        const res = await apiClient.get<{ enabled: boolean; public_key: string | null }>(
            '/notifications/vapid-public-key'
        );
        return res.data;
    },
    subscribePush: async (payload: {
        endpoint: string;
        keys: { p256dh: string; auth: string };
    }): Promise<{ ok: boolean }> => {
        const res = await apiClient.post<{ ok: boolean }>('/notifications/push-subscribe', payload);
        return res.data;
    },
    unsubscribePush: async (endpoint: string): Promise<{ ok: boolean }> => {
        const res = await apiClient.delete<{ ok: boolean }>('/notifications/push-subscribe', {
            data: { endpoint },
        });
        return res.data;
    },
};

export const calendarApi = {
    getCalendar: async (params: {
        date_from: string;
        date_to: string;
        include_undated?: boolean;
    }): Promise<CalendarResponse> => {
        const res = await apiClient.get<CalendarResponse>('/calendar', { params });
        return res.data;
    },
    rescheduleAssignment: async (
        ticketId: string,
        payload: { proposed_date: string; reason?: string | null }
    ): Promise<RescheduleActionResult> => {
        const res = await apiClient.post<RescheduleActionResult>(
            `/calendar/assignments/${ticketId}/reschedule`,
            payload
        );
        return res.data;
    },
    markVisitComplete: async (
        ticketId: string
    ): Promise<{ ticket_id: string; visit_completed_at: string }> => {
        const res = await apiClient.post<{ ticket_id: string; visit_completed_at: string }>(
            `/calendar/assignments/${ticketId}/visit-complete`
        );
        return res.data;
    },
    listRescheduleRequests: async (
        status?: RescheduleStatus
    ): Promise<RescheduleRequestItem[]> => {
        const res = await apiClient.get<RescheduleRequestItem[]>(
            '/calendar/reschedule-requests',
            { params: status ? { status } : undefined }
        );
        return res.data;
    },
    decideRescheduleRequest: async (
        requestId: string,
        payload: { decision: 'approve' | 'reject'; note?: string | null }
    ): Promise<RescheduleRequestItem> => {
        const res = await apiClient.post<RescheduleRequestItem>(
            `/calendar/reschedule-requests/${requestId}/decision`,
            payload
        );
        return res.data;
    },
    createBranchSchedule: async (
        payload: BranchScheduleCreateInput
    ): Promise<BranchScheduleItem> => {
        const res = await apiClient.post<BranchScheduleItem>('/calendar/schedules', payload);
        return res.data;
    },
    updateBranchSchedule: async (
        scheduleId: string,
        payload: {
            technician_id?: string;
            location_id?: string;
            scheduled_date?: string;
            visit_type?: string;
            notes?: string | null;
            status?: BranchScheduleStatus;
        }
    ): Promise<BranchScheduleItem> => {
        const res = await apiClient.patch<BranchScheduleItem>(
            `/calendar/schedules/${scheduleId}`,
            payload
        );
        return res.data;
    },
    deleteBranchSchedule: async (
        scheduleId: string
    ): Promise<{ ok: boolean; id: string }> => {
        const res = await apiClient.delete<{ ok: boolean; id: string }>(
            `/calendar/schedules/${scheduleId}`
        );
        return res.data;
    },
};
