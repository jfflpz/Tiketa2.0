import type { AvailabilityStatus, StaffRole } from './team';
import type { SupportMode } from './ticket';

export type RescheduleStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export interface RescheduleRequestItem {
  id: string;
  ticket_id: string;
  ticket_code: string;
  requester_id: string;
  requester_name: string;
  assignee_id: string;
  assignee_name: string;
  original_date: string | null;
  proposed_date: string;
  reason: string | null;
  status: RescheduleStatus;
  decision_by_id: string | null;
  decision_by_name: string | null;
  decision_at: string | null;
  decision_note: string | null;
  created_at: string;
}

export interface RescheduleActionResult {
  mode: 'applied' | 'pending';
  ticket_id: string;
  scheduled_date: string | null;
  visit_completed_at?: string | null;
  request: RescheduleRequestItem | null;
}

export interface CalendarAssignmentItem {
  ticket_id: string;
  ticket_code: string;
  status: string;
  scheduled_date: string | null;
  visit_completed_at?: string | null;
  assignee_id: string;
  assignee_name: string;
  assignee_avatar?: string | null;
  assignee_staff_title: string | null;
  assignee_availability_status: AvailabilityStatus;
  location_id: string;
  location_name: string | null;
  department_name?: string | null;
  company_name?: string | null;
  requestor_name?: string | null;
  task_code?: string | null;
  task_name?: string | null;
  mode?: SupportMode | null;
  resolved_risk?: 'Low' | 'Medium' | 'High' | 'Critical' | null;
  date_started?: string | null;
  date_finished?: string | null;
  duration?: number | null;
  pending_reschedule_id: string | null;
  pending_proposed_date: string | null;
}

export interface CalendarStaffItem {
  id: string;
  full_name: string;
  role: StaffRole;
  staff_title: string | null;
  location_id: string | null;
  availability_status: AvailabilityStatus;
  availability_note: string | null;
  availability_updated_at: string | null;
  availability_updated_by_id: string | null;
  availability_updated_by_name: string | null;
  avatar_url?: string | null;
}

export type BranchScheduleStatus = 'scheduled' | 'completed' | 'cancelled';

export interface BranchScheduleCreateInput {
  technician_id: string;
  location_id: string;
  scheduled_date: string;
  visit_type?: string;
  notes?: string | null;
  company_id?: string | null;
  department_id?: string | null;
  employee_id?: string | null;
  requester_id?: string | null;
  reporter_employee_id?: string | null;
  requester_name?: string | null;
  task_code?: string;
  subcategory_code?: string | null;
  mode?: SupportMode;
  description?: string | null;
  asset_id?: string | null;
  create_ticket?: boolean;
}

export interface BranchScheduleItem {
  id: string;
  technician_id: string;
  technician_name: string;
  technician_avatar?: string | null;
  technician_staff_title?: string | null;
  technician_availability_status: AvailabilityStatus;
  location_id: string;
  location_name: string | null;
  scheduled_date: string;
  visit_type: string;
  notes: string | null;
  status: BranchScheduleStatus;
  ticket_id?: string | null;
  ticket_code?: string | null;
  task_code?: string | null;
  task_name?: string | null;
  mode?: SupportMode | null;
  created_by_id: string | null;
  created_by_name: string | null;
  created_at: string;
}

export interface CalendarResponse {
  date_from: string;
  date_to: string;
  undated_count: number;
  assignments: CalendarAssignmentItem[];
  staff: CalendarStaffItem[];
  schedules?: BranchScheduleItem[];
}
