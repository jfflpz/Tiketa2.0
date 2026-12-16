import type {
  MonthlySlaRow,
  StaffUtilizationRow,
  DeptDemandRow,
  AgingBacklogRow,
  TransitLagRow,
  HardwareVulnerabilityRow,
  PmsComplianceRow,
  ChronicRequestorRow,
} from '../types/reportSchemas';
import { parseMonthSortKey } from '../utils/reportMappers';
import { formatDaysHMS, formatDurationHMS } from '../../../utils/timeFormat';

export interface ExplanationResult {
  text: string;
  isSummarized?: boolean;
  shownCount?: number;
  totalCount?: number;
}

export function generateExplanation(
  reportId: number,
  data: any[],
  dateRange: { dateFrom: string; dateTo: string }
): ExplanationResult {
  if (!data || data.length === 0) {
    return {
      text: 'No activity recorded for this reporting period under the active filters.',
    };
  }

  switch (reportId) {
    case 1: {
      // Monthly SLA
      const rows = data as MonthlySlaRow[];
      const totalTickets = rows.reduce((acc, r) => acc + (r.totalRequests || 0), 0);
      const totalCompleted = rows.reduce((acc, r) => acc + (r.completed || 0), 0);
      const overallCompletion = totalTickets > 0 ? ((totalCompleted / totalTickets) * 100).toFixed(1) : 'N/A';

      const chronological = [...rows].sort((a, b) => parseMonthSortKey(a.month) - parseMonthSortKey(b.month));
      const oldestRow = chronological[0];
      const latestRow = chronological[chronological.length - 1];
      const latestSlaRate = latestRow?.slaComplianceRate != null ? `${latestRow.slaComplianceRate.toFixed(1)}%` : 'N/A';
      const latestSameDayRate = latestRow?.sameDayResolutionRate != null ? `${latestRow.sameDayResolutionRate.toFixed(1)}%` : 'N/A';
      const latestAvgLabor = latestRow?.avgResolutionHours != null ? formatDurationHMS(latestRow.avgResolutionHours) : 'N/A';

      if (rows.length === 1) {
        return {
          text: `For **${rows[0].month}**, total requests recorded is **${totalTickets} requests** with **${totalCompleted} completed** (${overallCompletion}% resolved). **On-time resolution (within 2 days) stands at ${latestSlaRate}**, same-day completion is **${latestSameDayRate}**, and average repair time is **${latestAvgLabor}**.`,
        };
      }

      return {
        text: `Across **${rows.length} months** (${oldestRow.month} to ${latestRow.month}), total requests recorded is **${totalTickets} requests** with **${totalCompleted} completed** (${overallCompletion}% resolved). For the latest month (**${latestRow.month}**), **on-time resolution (within 2 days) is ${latestSlaRate}**, same-day completion is **${latestSameDayRate}**, and average repair duration is **${latestAvgLabor}**.`,
      };
    }

    case 2: {
      // Staff Productivity
      const rows = data as StaffUtilizationRow[];
      const totalAssigned = rows.reduce((acc, r) => acc + (r.totalAssigned || 0), 0);
      const totalHours = rows.reduce((acc, r) => acc + (r.totalHoursLogged || 0), 0);
      const topTech = [...rows].sort((a, b) => (b.completed || 0) - (a.completed || 0) || a.technician.localeCompare(b.technician))[0];

      const isSummarized = rows.length > 10;
      const disclosure = isSummarized ? ` (Showing top 10 of ${rows.length} technicians)` : '';

      return {
        text: `The IT team logged **${formatDurationHMS(totalHours)}** across **${totalAssigned} assigned tickets**. Top performer was **${topTech?.technician || 'Staff'}** with **${topTech?.completed || 0} completed tickets** and **${formatDurationHMS(topTech?.totalHoursLogged ?? 0)} logged**.${disclosure}`,
        isSummarized,
        shownCount: Math.min(rows.length, 10),
        totalCount: rows.length,
      };
    }

    case 3: {
      // Dept Demand
      const rows = data as DeptDemandRow[];
      const totalTickets = rows.reduce((acc, r) => acc + (r.totalTickets || 0), 0);
      const totalHours = rows.reduce((acc, r) => acc + (r.totalHoursConsumed || 0), 0);
      const topDept = [...rows].sort((a, b) => (b.totalTickets || 0) - (a.totalTickets || 0) || a.department.localeCompare(b.department) || a.location.localeCompare(b.location))[0];

      const isSummarized = rows.length > 10;
      const disclosure = isSummarized ? ` (Showing top 10 of ${rows.length} departments)` : '';

      return {
        text: `Departments submitted **${totalTickets} total requests** taking **${formatDurationHMS(totalHours)}** of support time. Highest demand was from **${topDept?.department || 'Operations'} (${topDept?.location || 'Pasay'})** with **${topDept?.totalTickets || 0} requests**, mainly for **${topDept?.primaryTask || 'Support'}**.${disclosure}`,
        isSummarized,
        shownCount: Math.min(rows.length, 10),
        totalCount: rows.length,
      };
    }

    case 4: {
      // Aging Backlog
      const rows = data as AgingBacklogRow[];
      const count = rows.length;
      const maxAge = Math.max(...rows.map((r) => r.daysOpen || 0), 0);
      const topLocation = rows[0]?.location || 'Terminal Network';

      const isSummarized = rows.length > 10;
      const disclosure = isSummarized ? ` (Showing top 10 oldest overdue tickets of ${rows.length} total)` : '';

      return {
        text: `There are **${count} open tickets waiting over 2 days**. The oldest unresolved ticket has been open for **${formatDaysHMS(maxAge)}**. Most waiting tickets are at **${topLocation}**.${disclosure}`,
        isSummarized,
        shownCount: Math.min(rows.length, 10),
        totalCount: rows.length,
      };
    }

    case 5: {
      // Transit Lag (Heuristic advice, not an SLA target)
      const rows = data as TransitLagRow[];
      const flaggedRows = rows.filter((r) => r.dataReviewRequired);
      const siteTravelRows = rows.filter((r) => r.supportMode === 'SITE' && r.lagToLaborRatio != null && r.lagToLaborRatio >= 24);
      const queueWaitRows = rows.filter((r) => r.supportMode !== 'SITE' && r.lagToLaborRatio != null && r.lagToLaborRatio >= 24);
      const monitoringRows = rows.filter((r) => r.lagToLaborRatio == null || r.lagToLaborRatio < 24);

      const isSummarized = rows.length > 10;
      const disclosure = isSummarized ? ` (Showing top 10 of ${rows.length} routes)` : '';

      const actions: string[] = [];
      if (siteTravelRows.length > 0) {
        actions.push(`review travel scheduling for **${siteTravelRows.length} on-site routes** (ratio >= 24)`);
      }
      if (queueWaitRows.length > 0) {
        actions.push(`review queue wait for **${queueWaitRows.length} remote routes** (ratio >= 24)`);
      }
      if (monitoringRows.length > 0 && actions.length === 0) {
        actions.push(`continue routine monitoring (**${monitoringRows.length} routes** within normal thresholds)`);
      }

      const reviewNote = flaggedRows.length > 0
        ? ` Note: **${flaggedRows.length} record(s) need timestamp review** because end time appeared earlier than travel start.`
        : '';

      return {
        text: `Travel vs. repair time compares waiting or travel duration against hands-on repair time across **${rows.length} operating hubs**. Suggested action: ${actions.join('; ')}.${reviewNote}${disclosure}`,
        isSummarized,
        shownCount: Math.min(rows.length, 10),
        totalCount: rows.length,
      };
    }

    case 6: {
      // Hardware Issues
      const rows = data as HardwareVulnerabilityRow[];
      const totalIncidents = rows.reduce((acc, r) => acc + (r.incidentsLogged || 0), 0);
      const totalLabor = rows.reduce((acc, r) => acc + (r.laborHours || 0), 0);
      const highRisk = rows.filter((r) => r.severityRiskScore >= 7);
      const topRisk = [...rows].sort((a, b) => (b.severityRiskScore || 0) - (a.severityRiskScore || 0) || (b.incidentsLogged || 0) - (a.incidentsLogged || 0) || a.location.localeCompare(b.location))[0];

      const isSummarized = rows.length > 10;
      const disclosure = isSummarized ? ` (Showing top 10 of ${rows.length} hardware issue spots)` : '';

      return {
        text: `Hardware tracking recorded **${totalIncidents} issues** requiring **${formatDurationHMS(totalLabor)}** of repair time. **${highRisk.length} issue spots marked High Priority (>=7.0)**; main issue is **${topRisk?.topFailureTask || 'Hardware'} at ${topRisk?.location || 'Terminal'}** with score **${topRisk?.severityRiskScore?.toFixed(1) || 0}/10**. Suggested action: **${topRisk?.stagingRecommendation || 'Monitor'}**.${disclosure}`,
        isSummarized,
        shownCount: Math.min(rows.length, 10),
        totalCount: rows.length,
      };
    }

    case 7: {
      // PMS Compliance (Planned service-plan coverage vs unplanned/excess activity)
      const rows = data as PmsComplianceRow[];
      const plannedRows = rows.filter((r) => r.status !== 'unplanned' && r.expectedServices != null);
      const unplannedRows = rows.filter((r) => r.status === 'unplanned' || r.expectedServices == null);

      const totalExpected = plannedRows.reduce((acc, r) => acc + (r.expectedServices || 0), 0);
      const plannedDone = plannedRows.reduce((acc, r) => acc + Math.min(r.pmsConducted || 0, r.expectedServices || 0), 0);
      const totalExcess = plannedRows.reduce((acc, r) => acc + Math.max(0, (r.pmsConducted || 0) - (r.expectedServices || 0)), 0);
      const unplannedDone = unplannedRows.reduce((acc, r) => acc + (r.pmsConducted || 0), 0);

      const isSummarized = rows.length > 10;
      const disclosure = isSummarized ? ` (Showing top 10 of ${rows.length} scheduled units)` : '';

      if (totalExpected === 0 && plannedRows.length === 0) {
        return {
          text: `Planned service denominators are unavailable when filtering by company (plans are configured by location and department). Completed activity records **${unplannedDone} total services conducted** across terminal stations.${disclosure}`,
          isSummarized,
          shownCount: Math.min(rows.length, 10),
          totalCount: rows.length,
        };
      }

      const coverageRate = totalExpected > 0 ? ((plannedDone / totalExpected) * 100).toFixed(1) : 'N/A';
      const compliantCount = plannedRows.filter((r) => r.status === 'compliant').length;
      const criticalCount = plannedRows.filter((r) => r.status === 'critical' || r.status === 'overdue').length;

      const excessNote = totalExcess > 0 ? ` Excess planned services conducted: **${totalExcess}**.` : '';
      const unplannedNote = unplannedDone > 0 ? ` Additional unplanned services: **${unplannedDone}**.` : '';

      return {
        text: `Preventative Maintenance tracks scheduled servicing against administrator targets. Service-plan coverage is **${coverageRate}%** (**${plannedDone} completed** of **${totalExpected} expected planned services**). **${compliantCount} schedules compliant**, with **${criticalCount} units overdue or critical** requiring technician dispatch.${excessNote}${unplannedNote}${disclosure}`,
        isSummarized,
        shownCount: Math.min(rows.length, 10),
        totalCount: rows.length,
      };
    }

    case 8: {
      // Chronic Requestors
      const rows = data as ChronicRequestorRow[];
      const totalRepeat = rows.reduce((acc, r) => acc + (r.repeatIncidents || 0), 0);
      const topChronic = [...rows].sort((a, b) => (b.repeatIncidents || 0) - (a.repeatIncidents || 0) || a.requestorName.localeCompare(b.requestorName))[0];

      const isSummarized = rows.length > 10;
      const disclosure = isSummarized ? ` (Showing top 10 of ${rows.length} repeat requestors)` : '';

      return {
        text: `Identified **${rows.length} staff members** with 3 or more recurring tickets, accounting for **${totalRepeat} repeat incidents**. Highest volume is **${topChronic?.requestorName || 'Employee'} (${topChronic?.department || 'Operations'})** with **${topChronic?.repeatIncidents || 0} repeat tickets**; recommended targeted training: **${topChronic?.sopTrainingTarget || 'Peripheral handling'}**.${disclosure}`,
        isSummarized,
        shownCount: Math.min(rows.length, 10),
        totalCount: rows.length,
      };
    }

    default:
      return {
        text: `Reporting summary for period **${dateRange.dateFrom} to ${dateRange.dateTo}**.`,
      };
  }
}
