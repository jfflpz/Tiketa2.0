import type { AvailabilityStatus, StaffRole } from './team';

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
  request: RescheduleRequestItem | null;
}

export interface CalendarAssignmentItem {
  ticket_id: string;
  ticket_code: string;
  status: string;
  scheduled_date: string | null;
  assignee_id: string;
  assignee_name: string;
  assignee_staff_title: string | null;
  assignee_availability_status: AvailabilityStatus;
  location_id: string;
  location_name: string | null;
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
}

export interface CalendarResponse {
  date_from: string;
  date_to: string;
  undated_count: number;
  assignments: CalendarAssignmentItem[];
  staff: CalendarStaffItem[];
}
