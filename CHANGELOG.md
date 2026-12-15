# Release Notes (Changelog)

Summary of updates in **Tiketa 2.0**.

---

## Latest Updates (EP3 — Dec 2026)
- **Non-Employee Support (`NE-0001`):** Support staff and walk-ins without an HR ID can now be registered as `NE-0001`, file/track tickets on `/report`, and later be promoted by an Admin to a regular HR ID while keeping full ticket history.
- **No-Block Resolution Without Email:** Technicians can resolve tickets even if a requester has no email on file, and email sending issues no longer fail ticket updates.
- **Data Clean-Up Tools:** Added an **Attention Needed** banner on Dashboard/Team to fill blank employee emails and link unlinked historical job logs (single or batch).
- **72-Hour Reopen Lock Fix:** Comments on a closed ticket no longer reset the 72-hour reopen deadline.
- **UI Polish (`PR #105`):** Aligned **Diagnosed Task** box height with **Repair Started**, updated verify dialog hints for `NE-0001`, and updated EP3 drawers/modals to match theme colors.

---

## Recent Feature Releases (Sprints 4–5 & UI v3)
- **Light Mode Redesign:** Updated Dashboard, Active Tickets, Workbench, Calendar, Assets, Locations, Team, and Kiosk views with an activity heatmap and streamlined layouts.
- **Workbench Stopwatch:** Added **Start Repairing** timer with live active/paused duration tracking.
- **Shared Calendar Scheduling:** Added branch visit scheduling (with auto-created Workbench tickets), reschedule approvals, grayed Done icons, and yellow Missed Date rings.
- **Kiosk Improvements:** Added date/time grouping in **My Tickets**, coworker lookup preview for **On-Behalf-Of** tickets, and **Delegations** so coworkers can confirm closures.
- **Assets & Categories:** Added hardware **Asset Registry** (with warranty tracking & service-age report) and **Category Catalog** with risk levels.

---

## Core Foundation (Sprints 1–3)
- **Zero-Account Kiosk:** Passwordless `/report` intake locked to verified Employee IDs, with two-way chat and 1-hour auto-closure for unconfirmed resolved tickets.
- **4-Tier Roles & Approvals:** Separated **Intern**, **IT Support**, **Supervisor**, and **Admin** roles with two-person approval for staff account creation/deactivation.
- **Reports & Exports:** Built 8 operational reports, filtered Job Log Excel exports, and Executive PowerPoint slide exports.
