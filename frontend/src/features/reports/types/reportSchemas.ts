import React from 'react';
import {
  Calendar,
  Users,
  Building2,
  Clock,
  Truck,
  Wrench,
  CheckSquare,
  AlertTriangle,
} from 'lucide-react';

export interface MonthlySlaRow {
  month: string;
  totalRequests: number;
  completed: number;
  pending: number;
  completionRate: number | null;
  remoteMode: number;
  siteMode: number;
  avgResolutionHours: number | null;
  sameDayResolutionRate: number | null;
  slaComplianceRate: number | null;
}

export interface StaffUtilizationRow {
  technician: string;
  totalAssigned: number;
  completed: number;
  pending: number;
  totalHoursLogged: number;
  avgTimePerTask: number | null;
  primaryLocation: string;
  mostFrequentTask: string;
}

export interface DeptDemandRow {
  company: string;
  department: string;
  location: string;
  totalTickets: number;
  totalHoursConsumed: number;
  topRequestor: string;
  primaryTask: string;
}

export interface AgingBacklogRow {
  dateStarted: string;
  daysOpen: number;
  companyDept: string;
  requestor: string;
  taskDescription: string;
  location: string;
  workedBy: string;
  status: string;
}

export interface TransitLagRow {
  location: string;
  supportMode: string;
  completedTickets: number;
  meanLaborMins: number | null;
  meanTurnaroundDays: number | null;
  meanTransitLagDays: number | null;
  lagToLaborRatio: number | null;
  dataReviewRequired: boolean;
  recommendedAction: string;
}

export interface HardwareVulnerabilityRow {
  location: string;
  company: string;
  topFailureTask: string;
  incidentsLogged: number;
  laborHours: number;
  severityRiskScore: number;
  stagingRecommendation: string;
}

export interface PmsComplianceRow {
  terminalLocation: string;
  department: string;
  expectedServices: number | null;
  pmsConducted: number;
  complianceRate: number | null;
  lastCompletedDate: string | null;
  servicedBy: string | null;
  status: 'compliant' | 'due' | 'overdue' | 'critical' | 'unplanned' | 'company-filtered';
}

export interface ChronicRequestorRow {
  requestorName: string;
  department: string;
  location: string;
  repeatIncidents: number;
  dominantTask: string;
  remoteResolutionRate: number | null;
  sopTrainingTarget: string;
}

export interface ReportMeta {
  id: number;
  title: string;
  shortTitle: string;
  icon: React.ElementType;
  description: string;
}

export const REPORT_TABS: ReportMeta[] = [
  {
    id: 1,
    title: 'Monthly Ticket Summary',
    shortTitle: 'Monthly Summary',
    icon: Calendar,
    description: 'Monthly ticket count, remote vs. on-site split, and how fast issues are closed.',
  },
  {
    id: 2,
    title: 'Technician Workload & Time',
    shortTitle: 'Technician Workload',
    icon: Users,
    description: 'Assigned vs. completed tickets, total repair time logged, and common tasks per technician.',
  },
  {
    id: 3,
    title: 'Requests by Department',
    shortTitle: 'Dept Requests',
    icon: Building2,
    description: 'Ticket counts and total repair time across operating departments and terminals.',
  },
  {
    id: 4,
    title: 'Open Over 2 Days',
    shortTitle: 'Overdue Tickets',
    icon: Clock,
    description: 'Open tickets waiting more than 48 hours that need follow-up or parts.',
  },
  {
    id: 5,
    title: 'Travel vs. Repair Time',
    shortTitle: 'Travel vs. Repair',
    icon: Truck,
    description: 'Compares travel and waiting time against actual hands-on repair time per hub.',
  },
  {
    id: 6,
    title: 'Frequent Hardware Issues',
    shortTitle: 'Hardware Issues',
    icon: Wrench,
    description: 'Repeated hardware breakdowns, total repair time, and priority level per terminal.',
  },
  {
    id: 7,
    title: 'Preventive Checkup Status',
    shortTitle: 'Checkup Status',
    icon: CheckSquare,
    description: 'Scheduled preventive maintenance progress across terminal stations and cashier PCs.',
  },
  {
    id: 8,
    title: 'Frequent Requestors',
    shortTitle: 'Repeat Requestors',
    icon: AlertTriangle,
    description: 'Employees with repeated support tickets who may benefit from a quick refresher or check.',
  },
];

export const HARDWARE_HOTSPOTS_REPORT_ID = 6;

export const EXPORTABLE_REPORT_TABS: ReportMeta[] = REPORT_TABS.filter(
  (t) => t.id !== HARDWARE_HOTSPOTS_REPORT_ID
);

export const REPORT_SLUGS: Record<number, string> = {
  1: 'monthly-sla',
  2: 'staff-productivity',
  3: 'department-demand',
  4: 'backlog-exception',
  5: 'transit-lag',
  6: 'hardware-vulnerability',
  7: 'pms-compliance',
  8: 'chronic-requestors',
};
