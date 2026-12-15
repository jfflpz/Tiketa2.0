// @spec BF-08: IT accounts, employee directory profiles & server dictionaries
import type { AppSliceCreator } from '../types';
import type { TeamMember, TeamRole, TeamMemberStatus, AvailabilityStatus, StaffAvailabilityItem } from '../../types/team';
import type { EmployeeProfile, StaffRole } from '../../types';
import {
  adminApi,
  directoryApi,
  usersApi,
  accountRequestsApi,
  extractApiErrorMessage,
  setAccessToken,
  BackendUser,
  UserCreateInput,
  EmployeeCreateInput,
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
      name: string;
      email: string;
      username?: string;
      role?: TeamRole;
      staffTitle?: string | null;
      systemRole: StaffRole;
      status?: TeamMemberStatus;
      custom_permissions?: string[];
      department: string;
      primaryLocation: string;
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
  updateEmployeeApi: (
    id: string,
    payload: Partial<AdminEmployeeItem>
  ) => Promise<boolean>;
  deleteEmployeeApi: (id: string, name?: string) => Promise<boolean>;
  deactivateEmployeeApi: (id: string, name?: string) => Promise<boolean>;

  fetchDictionaries: () => Promise<void>;

  createITMember: (member: {
    name: string;
    email: string;
    role: TeamRole;
    department: string;
    status: TeamMemberStatus;
    primaryLocation: string;
    username?: string;
    password?: string;
  }) => void;
  deleteITMember: (id: string) => void;
  createEmployee: (emp: {
    employee_id: string;
    full_name: string;
    email: string;
    company_id: string;
    company_name: string;
    location_id: string;
    location_name: string;
    department_id: string;
    department_name: string;
  }) => void;
  deleteEmployee: (employeeId: string) => void;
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

  try {
    const raw =
      localStorage.getItem(`tiketa_staff_meta_${u.username}`) ||
      localStorage.getItem(`tiketa_staff_meta_${u.id}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (!u.location_id && parsed.primaryLocation) locationName = parsed.primaryLocation;
      if (!u.department && parsed.department) dept = parsed.department;
      if (!u.staff_title && parsed.roleTitle) roleTitle = parsed.roleTitle as TeamRole;
    }
  } catch (e) {
    // Ignore storage parse error
  }

  // Pre-seed canonical technician hubs and departments if not overridden
  if (!localStorage.getItem(`tiketa_staff_meta_${u.username}`)) {
    if (u.username === 'technician') {
      if (!u.department) dept = 'Terminal Operations & PMS';
      if (!u.location_id) locationName = 'Caloocan Terminal (CAL)';
      if (!u.staff_title) roleTitle = 'Field Technician';
    } else if (u.username === 'tech_support') {
      if (!u.department) dept = 'IT Infrastructure & Support';
      if (!u.location_id) locationName = 'Pasay Terminal (PSY)';
      if (!u.staff_title) roleTitle = 'Field Technician';
    } else if (u.username === 'admin') {
      if (!u.department) dept = 'IT Systems Administration';
      if (!u.location_id) locationName = 'Main HQ / Central Fleet';
      if (!u.staff_title) roleTitle = 'Admin';
    }
  }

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

export const createTeamSlice: AppSliceCreator<TeamSlice> = (set, get) => ({
  itTeamMembers: [],
  staffAvailability: [],
  verifiedEmployeesList: [],
  nonEmployeesList: [],
  serverDictionaries: null,
  isLoadingTeam: false,
  teamError: null,

  fetchDictionaries: async () => {
    try {
      const data = await adminApi.getDictionaries();
      set({ serverDictionaries: data });
    } catch (err: unknown) {
      console.warn('Could not load dictionaries:', err);
    }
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
      if (isSupervisor && isRoleChanged && payload.systemRole) {
        updateData.role = payload.systemRole;
      }
      if (isSupervisor && (isDeactivating || isReactivating)) {
        updateData.is_active = payload.is_active;
      }
      if (payload.custom_permissions !== undefined) {
        updateData.custom_permissions = payload.custom_permissions;
      }
      if (payload.locationId !== undefined) {
        updateData.location_id = payload.locationId;
      }
      if (Object.keys(updateData).length > 0) {
        await adminApi.updateUser(id, updateData);
      }

      // Persist UI metadata locally
      const key = payload.username?.trim() || existingMember?.username || id;
      try {
        localStorage.setItem(
          `tiketa_staff_meta_${key}`,
          JSON.stringify({
            roleTitle: payload.role,
            department: payload.department,
            primaryLocation: payload.primaryLocation,
          })
        );
      } catch (e) {
        // ignore storage error
      }

      await get().fetchITMembers();
      if (!hasGovernedProposal) {
        get().addToast(
          'Staff Account Updated',
          `Account details for ${payload.name} saved successfully.`,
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
      const employees = await fetchAllDirectoryPages<EmployeeLookupResult>((offset, limit) =>
        adminApi.getEmployees({ offset, limit })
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

  // Backward compatibility handlers
  createITMember: (memberData) => {
    get().createITMemberApi({
      username: memberData.username || memberData.email.split('@')[0].toLowerCase().replace(/[^a-z0-9_.-]/g, ''),
      email: memberData.email,
      full_name: memberData.name,
      role: memberData.role === 'Admin' ? 'admin' : 'it',
      password: memberData.password || 'Tiketa2026!Pass',
    });
  },

  deleteITMember: (id) => {
    get().deleteITMemberApi(id);
  },

  createEmployee: (empData) => {
    get().createEmployeeApi({
      employee_id: empData.employee_id,
      full_name: empData.full_name,
      email: empData.email,
      company_id: empData.company_id,
      location_id: empData.location_id,
      department_id: empData.department_id,
    });
  },

  deleteEmployee: (employeeId) => {
    get().deleteEmployeeApi(employeeId);
  },
});
