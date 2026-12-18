// @spec UI-TEAM-01: Team, Roles, and Dispatch Models (Matching Reference Screenshot)
export type SystemRole = 'intern' | 'it' | 'admin' | 'supervisor';

export type StaffRole = 'intern' | 'it' | 'supervisor' | 'admin';

export type AvailabilityStatus = 'available' | 'busy' | 'on_leave' | 'off_duty';

export type TeamMemberStatus = 'active' | 'on_leave' | 'away' | 'offline' | 'pending' | 'inactive';

export type TeamRole =
  | 'Owner'
  | 'Admin'
  | 'Senior Analyst'
  | 'Field Technician'
  | 'Hardware Specialist'
  | 'Network Engineer'
  | 'Devops'
  | 'Helpdesk Dispatch';

export interface TeamMember {
  id: string;
  name: string;
  username?: string;
  email: string;
  role?: TeamRole | string;
  systemRole?: StaffRole;
  staffTitle?: string;
  avatar: string;
  department: string;
  status: TeamMemberStatus;
  primaryLocation: string;
  locationId?: string | null;
  ticketsClosed: number;
  activeTickets: number;
  flameScore: number;
  is_active?: boolean;
  custom_permissions?: string[];
  last_username_change_at?: string;
  username_cooldown_until?: string;
  availabilityStatus?: AvailabilityStatus;
  availabilityNote?: string | null;
  availabilityUpdatedAt?: string | null;
  availabilityUpdatedById?: string | null;
  availabilityUpdatedByName?: string | null;
}

export interface StaffAvailabilityItem {
  id: string;
  full_name: string;
  role: StaffRole;
  staff_title?: string | null;
  location_id?: string | null;
  availability_status: AvailabilityStatus;
  availability_note?: string | null;
  availability_updated_at?: string | null;
  availability_updated_by_id?: string | null;
  availability_updated_by_name?: string | null;
}

export interface WorkflowActivityItem {
  id: string;
  no: string; // 001, 002, etc.
  name: string;
  category: string;
  iconBg: string;
  trigger: 'Webhook' | 'Schedule' | 'Manual';
  runs: number;
  successRate: number;
  creator: {
    name: string;
    avatar: string;
    role: string;
  };
}

export interface TopContributor {
  id: string;
  rank: number;
  name: string;
  role: string;
  department: string;
  flameCount: number;
  avatar: string;
  medal?: 'gold' | 'silver' | 'bronze';
}

  export interface AccountRequest {
    id: string;
    request_type?: 'create' | 'deactivate' | 'role_change';
    target_user_id?: string | null;
    username: string;
    email: string;
    full_name: string;
    role: 'intern' | 'it' | 'supervisor' | 'admin';
    department?: string | null;
    location_id?: string | null;
    location_name?: string | null;
    status: 'pending' | 'approved' | 'rejected';
    rejection_reason?: string | null;
    requested_by_id: string;
    requester_name?: string | null;
    reviewed_by_id?: string | null;
    reviewer_name?: string | null;
    reviewed_at?: string | null;
    created_at: string;
    temporary_password?: string | null;
  }

  export interface EmployeeProfileRequest {
    id: string;
    employee_id?: string | null;
    is_id_pending?: boolean;
    full_name: string;
    email?: string | null;
    company_id: string;
    company_name: string;
    location_id: string;
    location_name: string;
    department_id: string;
    department_name: string;
    status: 'pending' | 'approved' | 'rejected';
    rejection_reason?: string | null;
    requested_by_id: string;
    requester_name?: string | null;
    reviewed_by_id?: string | null;
    reviewer_name?: string | null;
    reviewed_at?: string | null;
    approved_employee_id?: string | null;
    approved_requester_id?: string | null;
    created_at: string;
  }