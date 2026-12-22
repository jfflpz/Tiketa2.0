// @spec BF-08: IT accounts, employee directory profiles & server dictionaries
import type { AppSliceCreator } from '../types';
import type { TeamMember, TeamRole, TeamMemberStatus, AvailabilityStatus, StaffAvailabilityItem, EmployeeProfileRequest } from '../../types/team';
import type { EmployeeProfile, StaffRole } from '../../types';
import {
  adminApi,
  directoryApi,
  usersApi,
  accountRequestsApi,
  employeeRequestsApi,
  extractApiErrorMessage,
  setAccessToken,
  BackendUser,
  UserCreateInput,
  EmployeeCreateInput,
  EmployeeProfileRequestCreateInput,
  AutoCreateUnlinkedOut,
  MergeRequestersInput,
  MergeRequestersOut,
  DictionariesResponse,
  AdminEmployeeItem,
  EmployeeLookupResult,
  RequesterItem,
  PromoteRequesterInput,
  PromoteRequesterOut,
} from '../../api/client';

export interface TeamSlice {
  itTeamMembers: TeamMember[];
  staffAvailability: StaffAvailabilityItem[];
  verifiedEmployeesList: EmployeeProfile[];
  nonEmployeesList: RequesterItem[];
  serverDictionaries: DictionariesResponse | null;
  isLoadingTeam: boolean;
  teamError: string | null;

  fetchITMembers: () => Promise<void>;
  fetchStaffAvailability: () => Promise<void>;
  updateStaffAvailabilityApi: (
    userId: string,
    payload: {
      availability_status: AvailabilityStatus;
      availability_note?: string | null;
      expected_updated_at?: string | null;
    }
  ) => Promise<boolean>;
  createITMemberApi: (payload: UserCreateInput) => Promise<boolean>;
  updateITMemberApi: (
    id: string,
    payload: {
      name?: string;
      email?: string;
      username?: string;
      role?: StaffRole | TeamRole;
      staffTitle?: string | null;
      systemRole: StaffRole;
      status?: TeamMemberStatus;
      custom_permissions?: string[];
      department?: string;
      primaryLocation?: string;
      locationId?: string | null;
      is_active: boolean;
      password?: string;
      acting_admin_password?: string;
    }
  ) => Promise<boolean>;
  deleteITMemberApi: (id: string, name?: string) => Promise<boolean>;
  deactivateITMemberApi: (id: string, name?: string) => Promise<boolean>;

  fetchEmployees: () => Promise<void>;
  fetchNonEmployees: () => Promise<void>;
  promoteRequesterApi: (
    requesterId: string,
    payload: PromoteRequesterInput
  ) => Promise<PromoteRequesterOut | null>;
  createEmployeeApi: (payload: EmployeeCreateInput) => Promise<boolean>;
  createEmployeeProposalApi: (payload: EmployeeProfileRequestCreateInput) => Promise<EmployeeProfileRequest | null>;
  autoCreateUnlinkedApi: () => Promise<AutoCreateUnlinkedOut | null>;
  mergeRequestersApi: (payload: MergeRequestersInput) => Promise<MergeRequestersOut | null>;
  updateEmployeeApi: (
    id: string,
    payload: Partial<AdminEmployeeItem>
  ) => Promise<boolean>;
  deleteEmployeeApi: (id: string, name?: string) => Promise<boolean>;
  deactivateEmployeeApi: (id: string, name?: string) => Promise<boolean>;

  fetchDictionaries: (force?: boolean) => Promise<void>;
}

const mapBackendUserToTeamMember = (
  u: BackendUser,
  dictionaries: DictionariesResponse | null
): TeamMember => {
  const isAdm = u.role === 'admin';
  const loc = dictionaries?.locations.find((l) => l.id === u.location_id);
  let locationName = loc ? `${loc.name} (${loc.code})` : 'Main HQ / Regional Fleet';
  let dept =
    u.department ||
    (isAdm
      ? 'IT Systems Administration'
      : u.role === 'supervisor'
      ? 'IT Operations Supervision'
      : 'Terminal Support & Operations');
  let roleTitle: TeamRole | string =
    u.staff_title ||
    (isAdm
      ? 'Admin'
      : u.role === 'supervisor'
      ? 'Supervisor'
      : u.role === 'intern'
      ? 'IT Intern'
      : 'Field Technician');

  return {
    id: u.id,
    name: u.full_name,
    username: u.username,
    email: u.email,
    role: roleTitle,
    systemRole: u.role,
    staffTitle: u.staff_title ?? undefined,
    locationId: u.location_id ?? null,
    avatar:
    u.avatar_url ||
    `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(
      u.username
    )}&backgroundColor=${isAdm ? 'fed7aa' : 'b6e3f4'}`,
    department: dept,
    status: !u.is_active
      ? 'offline'
      : u.status === 'on_leave'
      ? 'on_leave'
      : 'active',
    primaryLocation: locationName,
    ticketsClosed: u.closed_repairs ?? 0,
    activeTickets: u.active_bench ?? 0,
    flameScore: 0,
    is_active: u.is_active,
    custom_permissions: u.custom_permissions || [],
    availabilityStatus: u.availability_status || 'available',
    availabilityNote: u.availability_note ?? null,
    availabilityUpdatedAt: u.availability_updated_at ?? null,
    availabilityUpdatedById: u.availability_updated_by_id ?? null,
    availabilityUpdatedByName: u.availability_updated_by_name ?? null,
  };
};

async function fetchAllDirectoryPages<T>(
  loader: (offset: number, limit: number) => Promise<T[]>,
  pageSize = 200
): Promise<T[]> {
  const results: T[] = [];
  for (let offset = 0; offset < 10000; offset += pageSize) {
    const page = await loader(offset, pageSize);
    results.push(...page);
    if (page.length < pageSize) break;
  }
  return results;
}

export const createTeamSlice: AppSliceCreator<TeamSlice> = (set, get) => {
  let dictionariesInFlight: Promise<void> | null = null;
  let dictionariesFetchedAt = 0;

  return {
  itTeamMembers: [],
  staffAvailability: [],
  verifiedEmployeesList: [],
  nonEmployeesList: [],
  serverDictionaries: null,
  isLoadingTeam: false,
  teamError: null,

  fetchDictionaries: async (force = false) => {
    const isFresh =
      !force &&
      get().serverDictionaries !== null &&
      Date.now() - dictionariesFetchedAt < 60_000;
    if (isFresh) return;
    if (!force && dictionariesInFlight) return dictionariesInFlight;

    let req: Promise<void> | null = null;
    req = (async () => {
      try {
        const data = await adminApi.getDictionaries();
        dictionariesFetchedAt = Date.now();
        set({ serverDictionaries: data });
      } catch (err: unknown) {
        console.warn('Could not load dictionaries:', err);
      } finally {
        if (dictionariesInFlight === req) {
          dictionariesInFlight = null;
        }
      }
    })();
    dictionariesInFlight = req;
    return req;
  },

  fetchITMembers: async () => {
    const currentAuthUser = get().currentUser;
    if (currentAuthUser?.role !== 'admin' && currentAuthUser?.role !== 'supervisor') {
      return;
    }
    set({ isLoadingTeam: true, teamError: null });
    try {
      const dicts = get().serverDictionaries;
      const users = await adminApi.getUsers({ offset: 0, limit: 100 });
      const mapped = users.map((u) => {
        const member = mapBackendUserToTeamMember(u, dicts);
        if (
          currentAuthUser &&
          (member.id === currentAuthUser.id ||
            member.email.toLowerCase() === currentAuthUser.email.toLowerCase()) &&
          currentAuthUser.avatarUrl
        ) {
          member.avatar = currentAuthUser.avatarUrl;
        }
        return member;
      });
      set({ itTeamMembers: mapped, isLoadingTeam: false });
    } catch (err: unknown) {
      const msg = extractApiErrorMessage(err, 'Failed to load IT team accounts from server');
      set({ teamError: msg, isLoadingTeam: false });
      get().addToast('Directory Sync Error', msg, 'warning');
    }
  },

  fetchStaffAvailability: async () => {
    try {
      const list = await usersApi.getStaffAvailability();
      set({ staffAvailability: list });
    } catch (err: unknown) {
      console.warn('Could not load staff availability:', err);
    }
  },

  updateStaffAvailabilityApi: async (userId, payload) => {
    try {
      const updated = await usersApi.updateStaffAvailability(userId, payload);
      const nextStatus = updated.availability_status || payload.availability_status;
      const nextNote = updated.availability_note ?? null;
      const nextUpdatedAt = updated.availability_updated_at ?? null;
      const nextUpdatedById = updated.availability_updated_by_id ?? null;
      const nextUpdatedByName = updated.availability_updated_by_name ?? null;

      set((state) => ({
        itTeamMembers: state.itTeamMembers.map((m: TeamMember) =>
          m.id === userId
            ? {
                ...m,
                availabilityStatus: nextStatus,
                availabilityNote: nextNote,
                availabilityUpdatedAt: nextUpdatedAt,
                availabilityUpdatedById: nextUpdatedById,
                availabilityUpdatedByName: nextUpdatedByName,
              }
            : m
        ),
        staffAvailability: state.staffAvailability.map((s: StaffAvailabilityItem) =>
          s.id === userId
            ? {
                ...s,
                availability_status: nextStatus,
                availability_note: nextNote,
                availability_updated_at: nextUpdatedAt,
                availability_updated_by_id: nextUpdatedById,
                availability_updated_by_name: nextUpdatedByName,
              }
            : s
        ),
        currentUser:
          state.currentUser && state.currentUser.id === userId
            ? {
                ...state.currentUser,
                availabilityStatus: nextStatus,
                availabilityNote: nextNote,
                availabilityUpdatedAt: nextUpdatedAt,
                availabilityUpdatedByName: nextUpdatedByName,
              }
            : state.currentUser,
      }));

      get().addToast(
        'Availability Updated',
        `${updated.full_name} is now marked ${nextStatus.replace('_', ' ')}.`,
        'success'
      );
      return true;
    } catch (err: unknown) {
      const status = (err as { response?: { status?: number } })?.response?.status;
      if (status === 409) {
        await Promise.all([get().fetchStaffAvailability(), get().fetchITMembers()]);
      }
      const msg = extractApiErrorMessage(err, 'Failed to update staff availability');
      get().addToast('Availability Update Failed', msg, 'warning');
      return false;
    }
  },

  createITMemberApi: async (payload: UserCreateInput) => {
    set({ teamError: null });
    try {
      await adminApi.createUser(payload);
      await get().fetchITMembers();
      get().addToast(
        'IT Account Created',
        `Account @${payload.username} (${payload.full_name}) successfully created.`,
        'success'
      );
      return true;
    } catch (err: unknown) {
      const msg = extractApiErrorMessage(err, 'Account creation failed: backend unreachable or error');
      set({ teamError: msg });
      get().addToast('Account Creation Failed', msg, 'warning');
      return false;
    }
  },

  updateITMemberApi: async (id, payload) => {
    try {
      const existingMember = get().itTeamMembers.find((m) => m.id === id);
      const currentAuthUser = get().currentUser;
      const currentUserId = currentAuthUser?.id;
      const isSupervisor = currentAuthUser?.role === 'supervisor';
      const isSelfEdit = Boolean(currentUserId && currentUserId === id);
      const isPeerLead = Boolean(
        existingMember &&
          !isSelfEdit &&
          (existingMember.systemRole === 'admin' || existingMember.systemRole === 'supervisor')
      );

      let passwordChanged = false;
      // 1. Administrative Password Reset (S5-12)
      if (payload.password && payload.password.trim()) {
        if (!payload.acting_admin_password || !payload.acting_admin_password.trim()) {
          throw new Error('Your current Admin password is required to reset target credentials.');
        }
        await adminApi.resetUserPassword(id, {
          admin_current_password: payload.acting_admin_password.trim(),
          new_password: payload.password.trim(),
          confirm_password: payload.password.trim(),
        });
        passwordChanged = true;
      }

      // If the admin reset their own password, the server incremented token_version += 1 and invalidated current session.
      // Do NOT fire downstream authenticated requests with dead token.
      if (isSelfEdit && passwordChanged) {
        setAccessToken(null);
        get().setCurrentUser(null);
        get().addToast(
          'Password Changed Successfully',
          'Your password has been updated. Active sessions were revoked for security; please sign in with your new password.',
          'success'
        );
        get().openLoginModal('admin');
        return true;
      }

      // 2. Governed Username Update (S5-13)
      if (
        !isPeerLead &&
        payload.username &&
        payload.username.trim() &&
        existingMember?.username &&
        payload.username.trim().toLowerCase() !== existingMember.username.toLowerCase()
      ) {
        await adminApi.updateUsername(id, {
          username: payload.username.trim(),
          acting_admin_password: payload.acting_admin_password,
        });
      }

      // 3. Governed Actions (B-03): Proposals for Admin; direct mutations for Supervisor
      let hasGovernedProposal = false;
      const isRoleChanged = Boolean(
        payload.systemRole && existingMember && payload.systemRole !== existingMember.systemRole
      );
      const isDeactivating = Boolean(payload.is_active === false && existingMember?.is_active);
      const isReactivating = Boolean(payload.is_active === true && existingMember?.is_active === false);

      if (!isSupervisor) {
        if (isRoleChanged && payload.systemRole) {
          await accountRequestsApi.create({
            request_type: 'role_change',
            target_user_id: id,
            role: payload.systemRole,
          });
          hasGovernedProposal = true;
          get().addToast(
            'Proposal Submitted',
            `Role change request for @${payload.username || existingMember?.username} to ${payload.systemRole.toUpperCase()} submitted to Pending Approvals Queue for Supervisor approval.`,
            'success'
          );
        }
        if (isDeactivating) {
          await accountRequestsApi.create({
            request_type: 'deactivate',
            target_user_id: id,
          });
          hasGovernedProposal = true;
          get().addToast(
            'Proposal Submitted',
            `Deactivation request for @${payload.username || existingMember?.username} submitted to Pending Approvals Queue for Supervisor approval.`,
            'success'
          );
        }
      }

      // 4. General Direct Profile Fields (plus direct role/status when Supervisor)
      const updateData: {
        full_name?: string;
        email?: string;
        role?: StaffRole;
        is_active?: boolean;
        staff_title?: string | null;
        department?: string | null;
        location_id?: string | null;
        custom_permissions?: string[];
      } = {};
      if (!isPeerLead) {
        if (payload.name !== undefined) {
          updateData.full_name = payload.name;
        }
        const existingEmail = (existingMember?.email || '').trim().toLowerCase();
        if (payload.email !== undefined && !existingEmail) {
          const cleanEmail = payload.email.trim().toLowerCase();
          if (cleanEmail) {
            updateData.email = cleanEmail;
          }
        }
        if (payload.staffTitle !== undefined) {
          const cleanTitle = payload.staffTitle?.trim() || '';
          updateData.staff_title = cleanTitle.length >= 2 ? cleanTitle : null;
        }
        if (payload.department !== undefined) {
          updateData.department = payload.department?.trim() || null;
        }
        if (payload.locationId !== undefined) {
          updateData.location_id = payload.locationId;
        }
      }
      if (isSupervisor && isRoleChanged && payload.systemRole) {
        updateData.role = payload.systemRole;
      }
      if (isSupervisor && (isDeactivating || isReactivating)) {
        updateData.is_active = payload.is_active;
      }
      if (payload.custom_permissions !== undefined) {
        updateData.custom_permissions = payload.custom_permissions;
      }
      if (Object.keys(updateData).length > 0) {
        await adminApi.updateUser(id, updateData);
      }

      await get().fetchITMembers();
      if (!hasGovernedProposal) {
        const displayTarget = payload.name || existingMember?.name || 'staff member';
        get().addToast(
          'Staff Account Updated',
          `Account details for ${displayTarget} saved successfully.`,
          'success'
        );
      }
      return true;
    } catch (err: unknown) {
      const msg = extractApiErrorMessage(err, 'Failed to update staff account');
      set({ teamError: msg });
      get().addToast('Account Update Failed', msg, 'warning');
      return false;
    }
  },

  deleteITMemberApi: async (id: string, name?: string) => {
    try {
      const created = await accountRequestsApi.create({
        request_type: 'deactivate',
        target_user_id: id,
      });
      await get().fetchITMembers();
      if (created?.status === 'approved') {
        get().addToast(
          'Account Deactivated',
          `Account for ${name ?? 'staff member'} has been deactivated.`,
          'success'
        );
      } else {
        get().addToast(
          'Deactivation Proposal Submitted',
          `Deactivation request for ${name ?? 'staff member'} submitted. Awaiting supervisor approval.`,
          'success'
        );
      }
      return true;
    } catch (err: unknown) {
      const msg = extractApiErrorMessage(err, 'Failed to submit deactivation request');
      get().addToast('Deactivation Request Failed', msg, 'warning');
      return false;
    }
  },

  deactivateITMemberApi: async (id: string, name?: string) => {
    return get().deleteITMemberApi(id, name);
  },

  fetchEmployees: async () => {
    try {
      const role = get().currentUser?.role;
      const fetcher =
        role === 'admin' || role === 'supervisor'
          ? adminApi.getEmployees
          : directoryApi.getStaffEmployees;
      const employees = await fetchAllDirectoryPages<EmployeeLookupResult>((offset, limit) =>
        fetcher({ offset, limit })
      );
      const mapped: EmployeeProfile[] = employees.map((e) => ({
        id: e.id,
        employee_id: e.employee_id,
        full_name: e.full_name,
        email: e.email ?? null,
        company_id: e.company_id,
        company_name: e.company_name || 'Five Star Bus Co.',
        location_id: e.location_id,
        location_name: e.location_name || 'Terminal Hub',
        department_id: e.department_id,
        department_name: e.department_name || 'Department',
        is_active: (e as any).is_active !== false,
      }));
      set({ verifiedEmployeesList: mapped });
    } catch (err: unknown) {
      console.warn('Could not load employees:', err);
    }
  },

  fetchNonEmployees: async () => {
    try {
      const requesters = await fetchAllDirectoryPages<RequesterItem>((offset, limit) =>
        directoryApi.listRequesters({
          requester_type: 'nonemployee',
          offset,
          limit,
        })
      );
      set({ nonEmployeesList: requesters });
    } catch (err: unknown) {
      console.warn('Could not load non-employee requesters:', err);
    }
  },

  promoteRequesterApi: async (requesterId, payload) => {
    try {
      const result = await adminApi.promoteRequester(requesterId, payload);
      await Promise.all([get().fetchNonEmployees(), get().fetchEmployees()]);
      get().addToast(
        'Requester Promoted',
        `${result.requester.full_name} regularized as Employee ${result.employee_id_number}. ${result.backfilled_tickets} historical ticket(s)
        linked.`,
        'success'
      );
      return result;
    } catch (err: unknown) {
      const msg = extractApiErrorMessage(err, 'Failed to promote non-employee requester');
      get().addToast('Promotion Failed', msg, 'warning');
      return null;
    }
  },

  createEmployeeApi: async (payload: EmployeeCreateInput) => {
    try {
      await adminApi.createEmployee(payload);
      await get().fetchEmployees();
      get().addToast(
        'Employee Profile Created',
        `${payload.full_name} (${payload.employee_id}) added to company directory.`,
        'success'
      );
      return true;
    } catch (err: unknown) {
      const msg = extractApiErrorMessage(err, 'Failed to create employee profile in directory');
      get().addToast('Employee Registration Failed', msg, 'warning');
      return false;
    }
  },

  createEmployeeProposalApi: async (payload: EmployeeProfileRequestCreateInput) => {
    try {
      const created = await employeeRequestsApi.create(payload);
      const idLabel = created.is_id_pending ? 'Pending HR ID (NE)' : `ID #${created.employee_id}`;
      if (created.status === 'approved') {
        await Promise.all([get().fetchEmployees(), get().fetchNonEmployees()]);
        get().addToast(
          created.is_id_pending ? 'Provisional Profile Created' : 'Employee Profile Created',
          `${created.full_name} (${idLabel}) added to directory.`,
          'success'
        );
      } else {
        get().addToast(
          'Submitted for Validation',
          `Employee profile for ${created.full_name} (${idLabel}) is pending Admin or Supervisor approval.`,
          'success'
        );
      }
      return created;
    } catch (err: unknown) {
      const msg = extractApiErrorMessage(err, 'Failed to submit employee profile proposal');
      get().addToast('Submission Failed', msg, 'warning');
      return null;
    }
  },

  autoCreateUnlinkedApi: async () => {
    try {
      const res = await directoryApi.autoCreateUnlinked();
      await Promise.all([
        get().fetchNonEmployees(),
        get().fetchEmployees(),
        get().fetchQueueApi(),
      ]);
      get().addToast(
        'Legacy Requestor Scan Complete',
        `Created ${res.created_requesters} provisional NE account(s), linked ${res.linked_tickets} ticket(s). ${res.duplicate_candidates_found} duplicate pair(s) flagged for review.`,
        'success'
      );
      return res;
    } catch (err: unknown) {
      const msg = extractApiErrorMessage(err, 'Failed to scan unlinked job logs');
      get().addToast('Scan Failed', msg, 'warning');
      return null;
    }
  },

  mergeRequestersApi: async (payload: MergeRequestersInput) => {
    try {
      const res = await directoryApi.mergeRequesters(payload);
      await Promise.all([
        get().fetchNonEmployees(),
        get().fetchEmployees(),
        get().fetchQueueApi(),
      ]);
      get().addToast(
        'Profiles Merged',
        `Merged into ${res.target.full_name}. Transferred ${res.merged_tickets} ticket(s).`,
        'success'
      );
      return res;
    } catch (err: unknown) {
      const msg = extractApiErrorMessage(err, 'Failed to merge duplicate profiles');
      get().addToast('Merge Failed', msg, 'warning');
      return null;
    }
  },

  updateEmployeeApi: async (id, payload) => {
    try {
      await adminApi.updateAdminEmployee(id, payload);
      await get().fetchEmployees();
      get().addToast(
        'Employee Profile Updated',
        `Profile for ${payload.full_name || 'employee'} saved successfully.`,
        'success'
      );
      return true;
    } catch (err: unknown) {
      const msg = extractApiErrorMessage(err, 'Failed to update employee profile');
      get().addToast('Update Failed', msg, 'warning');
      return false;
    }
  },

  deleteEmployeeApi: async (id: string, name?: string) => {
    try {
      const existing = get().verifiedEmployeesList.find((e) => e.id === id || e.employee_id === id);
      const targetId = existing?.id || id;
      await adminApi.deactivateAdminEmployee(targetId, existing as any);
      await get().fetchEmployees();
      get().addToast(
        'Employee Profile Deactivated',
        `${name ?? existing?.full_name ?? id} deactivated. Historical job logs preserved.`,
        'info'
      );
      return true;
    } catch (err: unknown) {
      const msg = extractApiErrorMessage(err, 'Failed to deactivate employee profile');
      get().addToast('Deactivation Failed', msg, 'warning');
      return false;
    }
  },

  deactivateEmployeeApi: async (id: string, name?: string) => {
    return get().deleteEmployeeApi(id, name);
  },
  };
};
