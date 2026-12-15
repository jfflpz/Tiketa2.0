# Tiketa 2.0 — User Guide

Quick, step-by-step instructions for every role.

---

## 1. Terminal Employees & Non-Employees

No account or password needed. Go to `/report`.

### Submit a Ticket
1. Enter your **Employee ID** (numbers only, e.g. `1042` — keep leading zeros) or **Non-Employee Ref** (e.g. `NE-0001`), plus your **Registered Email**.
   - *No email on file yet?* Ask IT Support or Admin to add your email first.
2. Confirm your **Company, Terminal, and Department** (locked automatically from your profile).
3. Choose **For Myself** or **Reporting on Behalf of Another Employee** (enter coworker ID and click **Verify Coworker** to confirm their name and terminal).
4. Pick an **Issue Category**, describe the problem (at least 10 characters), and click **Submit Help Request**.
5. Save your **Ticket Code** (e.g. `T-2612-0005`).

### Track, Confirm, or Reopen
- **My Tickets:** Verify with your ID + email to see all your requests grouped by date and open chat.
- **Track Code:** Check live ticket status anytime with just the ticket code.
- **Confirm Done:** Open the email link (valid for **72 hours**) or go to **My Tickets**, check both sign-off boxes, and submit. *If no action is taken, resolved tickets auto-close after **1 hour**.*
- **Reopen:** If the issue returns within **72 hours** of closing, click **Reopen** and state why. Past 72 hours, submit a new ticket.

---

## 2. IT Intern & IT Support

### Quick Walk-In / Viber Ticket
1. Click **Walk-in / Viber Intake**.
2. Enter the employee's ID (or `NE-0001`).
3. If the ID is not found, click **Register as Non-Employee (Auto NE-ID)** *(IT Support/Supervisor/Admin only)*, leave the reference code blank to auto-generate `NE-XXXX`, and share the badge with the requester.
4. Pick the category, support mode (**Remote** or **On-Site**), description, and submit.

### Claim & Repair Workflow
1. **Claim (`IT Support` / `Admin`):** Open **Active Tickets** and click **Claim Ticket** to move it to your **Workbench**. *(Interns work on tickets assigned to them.)*
2. **Start Timer:** In **Active Workbench**, click **Start Repairing** to start the repair timer. Use **Pause Work** / **Resume Work** whenever you step away or wait on parts.
3. **Update Details:** Change the **Diagnosed Task** if the employee picked the wrong issue, follow or apply a **Saved Repair Guide**, and chat with the employee.
4. **Resolve:** Click **Mark Repair Resolved** and confirm **Remote** or **On-Site**.
   - If the employee has no email, the ticket still resolves (`Resolved (No Email)`).
   - If email sending fails, use **Reissue Verification Link** later once email/connection is fixed.

### Fixing Missing Data & Job Logs
- If a yellow **Directory & Historical Data Attention Needed** banner appears on your Dashboard:
  - Click **Complete Missing Emails** to fill blank emails (once saved, only Admins can edit it again).
  - Click **Review Unlinked Logs** → **Job Logs** → toggle **Unlinked Only** → click **Link** to match old logs to a real Employee or Non-Employee (check the batch box to link all identical entries at once).

### Shared Calendar & Assets
- **Calendar:** Check your schedule. Grayed avatars mean finished; yellow rings mean past-due (**Missed Date**). Click any ticket entry to **Request Reschedule**.
- **Assets:** Look up equipment, check warranty dates, and register/update hardware (`IT Support` / `Admin`).

---

## 3. IT Supervisor

- **Monitor Operations:** View **Active Tickets**, **Job Logs**, **Terminal Hubs**, and **Assets**, and assign/reassign open or active tickets to technicians. *(Supervisors cannot claim, start/pause timers, resolve, or reopen tickets.)*
- **Schedule Branch Visits:** In **Shared Calendar**, click **Schedule Visit** to assign a technician to a terminal on a specific date (this can also auto-create an active ticket on their Workbench).
- **Approve Reschedules:** Review technician **Reschedule Requests** on the Calendar and **Approve** or **Reject** with a note.
- **Approve Staff Accounts:** Go to **Team → Proposals & Approvals** to approve or reject Admin-submitted account creations and deactivations. Copy and securely share the one-time temporary password shown after approving a new user.
- **Reports & Exports:** Open **Analytics & Reports** for the 8 Standard Reports, Asset Service-Age, and Classification & Risk. Export spreadsheets (**Export XLSX**) or slide decks (**Export Executive PPTX**).

---

## 4. Admin

Has full operational access, plus:
- **Directory Management (`Team`):** Add/edit/deactivate employees, filter **Missing Email Only**, overwrite existing emails, and click **Promote to Employee** on any `NE-0001` non-employee once HR issues their numeric ID (keeps ticket history and saves `NE-0001` as an archive tag).
- **Staff Governance (`Team`):** Propose new staff accounts (`Intern`, `IT Support`, `Supervisor`) or deactivations for Supervisor sign-off, manage custom per-user permissions, and approve username changes.
- **System Setup:** Configure **Terminal Hubs & Departments**, **Categories & Default Risk**, and force-close unconfirmed resolved tickets after **72 hours**.
- **Bulk Import Scripts (CLI):** Import HR directories (`seed_directory`) and historical logs (`seed_historical_logs`) from `.xlsx` / `.csv` files on the server.
