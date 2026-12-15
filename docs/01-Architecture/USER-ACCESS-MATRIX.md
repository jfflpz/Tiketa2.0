# User Access Matrix

Who can see and do what in **Tiketa 2.0**.

---

## 1. User Roles

| Role | Who It Is | Starting Screen | What They Focus On |
| :--- | :--- | :--- | :--- |
| **Employee / Non-Employee** | Branch & terminal staff *(no login required)* | Report Page (`/report`) | Submit help requests, track tickets, chat with IT, confirm finished work. |
| **IT Intern** | Trainee technician | Active Workbench | Work on tickets assigned to them, follow repair checklists, view shared calendar. |
| **IT Support** | Regular technician | Active Tickets | Claim open tickets, log walk-in/Viber requests, repair, link logs, fill missing emails. |
| **IT Supervisor** | Operations lead | Analytics & Reports | Monitor all tickets/logs, schedule branch visits, approve reschedules & staff accounts, export reports. |
| **Admin** | System owner / IT Head | Overview Dashboard | Everything above plus directory edits, Non-Employee promotions, hub/category setup, and user permissions. |

> **Note on Custom Permissions:** Admins can grant extra permissions to individual staff accounts (for example, allowing an IT Support staff member to view analytics or team accounts) from **Team → IT Specialists → Edit**.

---

## 2. Screen Access

| Screen | Employee | IT Intern | IT Support | IT Supervisor | Admin |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Employee Kiosk** (Create / My Tickets / Track) | ✅ | — | — | — | — |
| **Overview Dashboard** | ❌ | ✅ *(Own stats)* | ✅ *(Own stats)* | ❌ | ✅ *(Full)* |
| **Active Tickets** | ❌ | ❌ | ✅ | ✅ *(View & assign)* | ✅ |
| **Active Workbench** | ❌ | ✅ *(Assigned only)* | ✅ | ❌ | ✅ |
| **Shared Calendar** | ❌ | ✅ | ✅ | ✅ | ✅ |
| **Asset Registry** | ❌ | ✅ *(View)* | ✅ *(View & edit)* | ✅ *(View)* | ✅ |
| **Repair Notes Library** | ❌ | ✅ *(Read)* | ✅ *(Create & edit own)* | ❌ | ✅ *(Full)* |
| **Job Logs Sheet** | ❌ | ✅ *(Own)* | ✅ *(Own + Unlinked)* | ✅ *(All)* | ✅ *(All)* |
| **Terminal Hubs** | ❌ | ❌ | ✅ *(View)* | ✅ *(View)* | ✅ *(Full setup)* |
| **Analytics & Reports** | ❌ | ❌ | ❌ | ✅ | ✅ |
| **Team & Directory** | ❌ | ❌ | ❌ | ✅ | ✅ |
| **Category Catalog** | ❌ | ❌ | ❌ | ❌ | ✅ |

---

## 3. Actions by Role

| Action | Employee | IT Intern | IT Support | IT Supervisor | Admin |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Report a problem / report for a coworker** | ✅ | — | — | — | — |
| **Confirm repair done or reopen (within 72 hrs)** | ✅ | ❌ | ❌ | ❌ | ❌ *(Close >72h only)* |
| **Delegate confirmation access to a coworker** | ✅ | ❌ | ✅ | ❌ | ✅ |
| **Log Walk-in / Viber ticket** | ❌ | ✅ | ✅ | ✅ | ✅ |
| **Claim open ticket** | ❌ | ❌ | ✅ | ❌ | ✅ |
| **Assign / reassign ticket to a technician** | ❌ | ❌ | ❌ | ✅ | ✅ |
| **Start, pause, or resume repair timer** | ❌ | ✅ *(Assigned)* | ✅ *(Assigned)* | ❌ | ✅ |
| **Reclassify task or add diagnosis notes** | ❌ | ✅ *(Assigned)* | ✅ *(Assigned)* | ✅ | ✅ |
| **Mark ticket resolved** | ❌ | ✅ *(Assigned)* | ✅ *(Assigned)* | ❌ | ✅ |
| **Reopen ticket (within 72 hrs of close)** | ✅ | ✅ *(Assigned)* | ✅ *(Assigned)* | ❌ | ✅ |
| **Force-close unconfirmed ticket (after 72 hrs)** | ❌ | ❌ | ❌ | ❌ | ✅ |
| **Create or delete branch calendar visits** | ❌ | ❌ | ❌ | ✅ | ✅ |
| **Request ticket reschedule** | ❌ | ✅ *(Assigned)* | ✅ *(Assigned)* | ✅ *(Instant)* | ✅ *(Instant)* |
| **Approve / reject reschedule requests** | ❌ | ❌ | ❌ | ✅ | ✅ |
| **Register Non-Employee (`NE-0001`)** | ❌ | ❌ | ✅ | ✅ | ✅ |
| **Promote `NE-0001` to regular Employee ID** | ❌ | ❌ | ❌ | ❌ | ✅ |
| **Fill missing (blank) directory emails** | ❌ | ❌ | ✅ | ✅ | ✅ |
| **Overwrite an existing email** | ❌ | ❌ | ❌ | ❌ | ✅ |
| **Link unlinked historical job logs** | ❌ | ❌ | ✅ | ✅ | ✅ |
| **Add / edit regular Employees** | ❌ | ❌ | ❌ | ❌ | ✅ |
| **Propose new IT staff or deactivation** | ❌ | ❌ | ❌ | ❌ | ✅ |
| **Approve / reject IT staff proposals** | ❌ | ❌ | ❌ | ✅ | ❌ |
| **Register / edit hardware assets** | ❌ | ❌ | ✅ | ❌ | ✅ |
| **Export Job Logs & Reports (XLSX / PPTX)** | ❌ | ❌ | ❌ | ✅ | ✅ |
