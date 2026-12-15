# Canonical Data Dictionary & Database Schema (ERD)

**System:** Tiketa 2.0  
**Database Engine:** PostgreSQL 16 (`28` tables across Alembic migrations `0001` through `0030`)  
**Schema Authority:** [`backend/app/models/`](../../backend/app/models) and [`backend/alembic/versions/`](../../backend/alembic/versions)

---

## 1. Entity Relationship Diagram (28 Tables)

```mermaid
erDiagram
    companies ||--o{ employees : employs
    locations ||--o{ location_departments : pairs
    departments ||--o{ location_departments : pairs
    location_departments ||--o{ employees : scopes
    employees |o--o| requesters : links_employee
    companies ||--o{ requesters : owns
    locations ||--o{ requesters : locates
    departments ||--o{ requesters : assigns
    users |o--o{ requesters : creates

    locations |o--o{ users : home_location
    users ||--o| user_profile_photos : photo
    users ||--o{ account_requests : requests
    users |o--o{ account_requests : reviews
    users |o{ account_requests : targets

    companies ||--o{ assets : owns
    locations ||--o{ assets : houses
    departments ||--o{ assets : assigns
    requesters |o--o{ assets : assigned_to
    users |o--o{ assets : creates

    task_categories |o--o{ task_categories : parent_code
    task_categories ||--o{ task_category_events : audits
    users |o--o{ task_category_events : actor

    companies ||--o{ tickets : owns
    location_departments ||--o{ tickets : scopes
    employees |o--o{ tickets : subject_employee
    employees |o--o{ tickets : reporter_employee
    employees |o--o{ tickets : confirmed_by
    requesters |o--o{ tickets : requester
    users |o--o{ tickets : creator_or_assignee
    task_categories ||--o{ tickets : classifies
    assets |o--o{ tickets : references

    tickets ||--o{ ticket_technicians : assigns
    users ||--o{ ticket_technicians : works
    tickets ||--o{ ticket_comments : has
    tickets ||--o{ ticket_attachments : has
    tickets ||--o{ ticket_events : logs
    tickets ||--o{ ticket_work_intervals : tracks
    tickets ||--o{ ticket_delegations : grants
    tickets ||--o{ reschedule_requests : reschedules
    tickets |o--o{ location_observations : gps_tag

    users ||--o{ technician_schedules : visits
    locations ||--o{ technician_schedules : hosts
    tickets |o--o{ technician_schedules : linked_ticket

    location_departments ||--o{ maintenance_plans : pms_scope
    task_categories ||--o{ maintenance_plans : pms_task

    task_categories ||--o{ repair_notes : guide_category
    repair_notes ||--o{ repair_note_steps : steps
    tickets ||--o| ticket_checklists : checklist
    repair_notes |o--o{ ticket_checklists : snapshot_source
    ticket_checklists ||--o{ ticket_checklist_steps : checklist_steps
```

*(Note: `ticket_counters` is a standalone atomic sequence table holding both `YYMM` ticket counters and `'NE'` non-employee counters.)*

---

## 2. Canonical 15-Column Job Log Mapping (`tickets` Table)

The 15 legacy operational ledger columns map directly onto normalized `tickets` columns and relationships (`GET /api/v1/tickets/history` & `GET /api/v1/tickets/job-logs/export`):

| # | Job Log Header | Authoritative Column / Source | Type / Constraints | Notes |
| :---: | :--- | :--- | :--- | :--- |
| 1 | **Company** | `tickets.company_id` → `companies.code` | `UUID FK` | 13 seeded fleets (`FS`, `BTCI`, `LCTI`, etc.) |
| 2 | **Mode** | `tickets.mode` | `VARCHAR(20) NULL` | `'REM'` (Remote) or `'SITE'` (On-Site); required on `RESL`/`CLSD` (`ck_tickets_mode`, `ck_tickets_resolved`) |
| 3 | **Department** | `tickets.department_id` → `departments.name` | `UUID FK` | Enforced via composite FK `(location_id, department_id) -> location_departments` |
| 4 | **Requestor** | `tickets.requester_name` + `requester_id` / `employee_id` | `VARCHAR(150) NOT NULL` | Linked to `Employee` and/or `Requester` (`NULL` allowed on legacy unlinked imports) |
| 5 | **Task** | `tickets.task_code` → `task_categories.name` | `VARCHAR(50) FK` | Reclassifiable by IT (`reported_issue_code` preserves original kiosk selection) |
| 6 | **Description** | `tickets.description_enc` | `TEXT NOT NULL` | Stored AES-256-GCM encrypted |
| 7 | **Month** | `tickets.month` | `VARCHAR(30) NOT NULL` | Period label (`%B %Y`) derived from `date_started` |
| 8 | **Date Started** | `tickets.date_started` | `DATE NOT NULL` | Local date (`Asia/Manila`) |
| 9 | **Time Started** | `tickets.started_at` (or `repair_started_at`) | `TIMESTAMPTZ NULL` | Claim/assignment timestamp; `repair_started_at` captures Start Repairing stopwatch |
| 10 | **Time Finished** | `tickets.resolved_at` | `TIMESTAMPTZ NULL` | Captured on transition to `RESL` |
| 11 | **Duration** | `tickets.duration` | `NUMERIC(10,4) NULL` | Derived labor hours (4 decimals); also tracked via `active_labor_seconds` & `elapsed_seconds` |
| 12 | **Date Finished** | `tickets.date_finished` | `DATE NULL` | Required on `RESL`/`CLSD` (`>= date_started`) |
| 13 | **Status** | `tickets.status` | `VARCHAR(20) NOT NULL` | `'OPEN'`, `'PROG'`, `'RESL'`, `'CLSD'` |
| 14 | **Location** | `tickets.location_id` → `locations.name` | `UUID FK` | Terminal Hub (`PSY`, `CMA`, `CAL`, `TBD`, etc.) |
| 15 | **Worked By** | `tickets.assigned_tech_id` + `ticket_technicians` | `UUID FK` / M:N | Primary assignee + collaborator technicians |

---

## 3. Complete Table Inventory (28 Tables)

### 3.1 Organization & Identity Directory
- **`companies`** (`company.py`): `id`, `code` (unique), `name` (unique), `is_active`, timestamps.
- **`departments`** (`department.py`): `id`, `code` (unique), `name` (unique), `is_active`, timestamps.
- **`locations`** (`location.py`): `id`, `code` (unique), `name` (unique), `address` (nullable), `is_active`, timestamps.
- **`location_departments`** (`ticket.py`): Composite PK `(location_id, department_id)`, `is_default`, `is_active` (`0012`). Enforces valid department pairings per terminal hub.
- **`employees`** (`employee.py`): `id`, `employee_id` (unique, `ck_employees_numeric_id`: `^[0-9]{1,50}$`), `full_name`, `email` (**nullable** as of `0030`), `company_id`, `location_id`, `department_id`, `is_active`, composite FK `(location_id, department_id)` (`fk_employees_scope`), partial unique index `uq_employees_email_not_null` (`WHERE email IS NOT NULL`).
- **`requesters`** (`employee.py`): Unified requester identity (`0021`, `0030`). Holds both employee-backed profiles (`requester_type='employee'`, `employee_record_id` unique FK) and walk-in/vendor profiles (`requester_type='nonemployee'`, `external_ref` e.g. `NE-0001`). Partial unique indexes: `uq_requesters_external_ref_not_null` and `uq_requesters_nonemp_email_not_null` (`WHERE requester_type = 'nonemployee' AND email IS NOT NULL`).

### 3.2 Staff Users & Governance
- **`users`** (`user.py`): `id`, `username` (unique), `email` (unique), `password_hash` (Argon2id), `full_name`, `role` (`'intern'|'it'|'supervisor'|'admin'`), `staff_title` (`0015`), `location_id`, `is_active`, `token_version`, `last_username_changed_at` (`0013`), `availability_status` (`'available'|'busy'|'on_leave'|'off_duty'`, `0019`), `availability_note`, `availability_updated_at`, `availability_updated_by_id`, `custom_permissions` (JSON/JSONB array, `0014`).
- **`user_profile_photos`** (`user.py`): `user_id` PK (`ON DELETE CASCADE`), `photo_enc` (`Text`), `mime_type`, `updated_at`.
- **`account_requests`** (`account_request.py`): Two-person governance proposals (`request_type IN ('create','deactivate')`, `role IN ('intern','it','supervisor')`, `status IN ('pending','approved','rejected')`), `target_user_id`, `requested_by_id`, `reviewed_by_id`, `reviewed_at`, `rejection_reason`. Partial unique indexes prevent duplicate pending create/deactivate requests (`0011`).

### 3.3 Assets & Task Categories
- **`assets`** (`asset.py`, `0023`): `id`, `asset_tag` (unique), `serial_number` (partial unique `uq_assets_serial_number`), `name`, `asset_type`, `manufacturer`, `model`, `company_id`, `location_id`, `department_id`, `assigned_requester_id`, `acquired_at`, `acquisition_cost` (`>= 0`), `warranty_expires_at` (`>= acquired_at`), `status` (`'active'|'maintenance'|'retired'`), `is_active`, `created_by_id`.
- **`task_categories`** (`ticket.py`, `0002`, `0024`): `code` PK, `name` (unique), `parent_code` self-FK (`ck_task_categories_not_self_parent`), `default_risk` (`'Low'|'Medium'|'High'|'Critical'`), `is_active`.
- **`task_category_events`** (`ticket.py`, `0024`): Immutable audit log for category creates/edits (`category_code`, `actor_*`, `event_type`, `changes` JSONB).

### 3.4 Ticketing Core, Labor, Scheduling & Delegations
- **`ticket_counters`** (`ticket.py`): `month VARCHAR(4) PK`, `value INTEGER NOT NULL`. Allocates `T-YYMM-NNNN` ticket codes and `NE-0001` (`month='NE'`) non-employee external refs.
- **`tickets`** (`ticket.py`): Central ticket entity including `employee_id`, `requester_id`, `reporter_employee_id`, `reporter_name`, `creator_id`, `assigned_tech_id`, `asset_id`, `reported_issue_code`, `task_code`, `resolved_risk` / `risk_source` / `risk_overridden_*`, `service_cost`, `repair_started_at` (`0028`), `is_paused` / `paused_at` / `active_labor_seconds` / `elapsed_seconds` (`0017`), `scheduled_date` (`0020`), `closure_token_hash` / `closure_token_expires_at` (`0009`), `user_confirmed_at`, `closed_at` (`0029`), `auto_close_at` / `closure_reason` (`0018`), `confirmed_by_*` / `confirmed_via_delegation_id` (`0022`), `historical_hash` (unique).
- **`ticket_technicians`** (`ticket.py`): Composite PK `(ticket_id, technician_id)`, `assigned_at`, `is_primary` (supports collaborators).
- **`ticket_comments`** (`ticket.py`): `id`, `ticket_id`, `user_id` (nullable for employee comments), `author_name`, `author_role`, `body_enc`, `is_internal`.
- **`ticket_attachments`** (`ticket.py`): `id`, `ticket_id`, `user_id`, `file_name`, `mime_type`, `file_size`, `content_enc` (`LargeBinary`).
- **`ticket_events`** (`ticket.py`, `0016`): Immutable timeline events (`created`, `claimed`, `assigned`, `repair_started`, `paused`, `resumed`, `resolved`, `auto_closed`, `reopened`, `requester_linked`, etc.).
- **`ticket_work_intervals`** (`ticket.py`, `0017`): `id`, `ticket_id`, `technician_id`, `started_at`, `ended_at`, `pause_reason`. Enforces at most 1 open interval per ticket (`uq_ticket_open_interval` `WHERE ended_at IS NULL`).
- **`ticket_delegations`** (`ticket.py`, `0022`): `id`, `ticket_id`, `requester_id`, `delegate_employee_id`, `can_track`, `can_confirm`, `expires_at`, `revoked_at`, `granted_by_*`.
- **`reschedule_requests`** (`ticket.py`, `0020`): `id`, `ticket_id`, `requester_id`, `assignee_id`, `original_date`, `proposed_date`, `reason`, `status` (`'pending'|'approved'|'rejected'|'cancelled'`), `decision_*`. Unique pending constraint `uq_reschedule_pending_ticket`.
- **`technician_schedules`** (`ticket.py`, `0026`, `0027`): `id`, `technician_id`, `location_id`, `ticket_id` (nullable FK), `scheduled_date`, `visit_type`, `notes`, `status` (`'scheduled'|'completed'|'cancelled'`), `created_by_id`.
- **`maintenance_plans`** (`ticket.py`): PMS expectations per `(location_id, department_id, task_code, month_start)` for `PC-PMS` & `PRN-PMS`.

### 3.5 Repair Notes, Checklists & Telemetry
- **`repair_notes`** (`repair_note.py`, `0007`): Reusable SOP guides (`title`, `task_code`, `symptom_and_fix_enc`, `author_id`, `updated_by_id`, `source_ticket_id`, `revision`).
- **`repair_note_steps`** (`repair_note.py`, `0007`): Ordered checklist steps (`repair_note_id`, `position`, `text_enc`).
- **`ticket_checklists`** (`repair_note.py`, `0007`): Per-ticket checklist header (`ticket_id` unique, `source_repair_note_id`, `guide_title_snapshot`, `guide_body_enc`, `applied_by_id`).
- **`ticket_checklist_steps`** (`repair_note.py`, `0007`): Checkable steps enforcing `completed` consistency with `completed_at` & `completed_by_id` (`ck_ticket_checklist_steps_completion`).
- **`location_observations`** (`location_observation.py`, `0006`): Kiosk GPS captures (`session_id`, `latitude`, `longitude`, `accuracy`, `captured_at`, `ip_digest`, `ticket_id`).

---

## 4. Field-Level Encryption Inventory (`*_enc`)

All sensitive free-text notes, contact emails stored on tickets, binary uploads, and staff photos use AES-256-GCM encryption via `APP_FIELD_ENCRYPTION_KEY`:

1. `user_profile_photos.photo_enc` (`Text`)
2. `tickets.requester_contact_enc` (`Text NULL`)
3. `tickets.description_enc` (`Text`)
4. `tickets.diagnosis_enc` (`Text NULL`)
5. `tickets.resolution_notes_enc` (`Text NULL`)
6. `ticket_comments.body_enc` (`Text`)
7. `ticket_attachments.content_enc` (`LargeBinary`)
8. `repair_notes.symptom_and_fix_enc` (`Text`)
9. `repair_note_steps.text_enc` (`Text`)
10. `ticket_checklists.guide_body_enc` (`Text NULL`)
11. `ticket_checklist_steps.text_enc` (`Text`)

---

## 5. Migration Evolution Summary (`0001`–`0030`)

| Range | Milestone |
| :--- | :--- |
| `0001`–`0005` | Initial directory, operational schema, report indexes, `reported_issue_code` + encrypted notes, pure numeric `employee_id` (`0005`) |
| `0006`–`0009` | GPS `location_observations`, `repair_notes` & `ticket_checklists`, employee verification comments, 72h `closure_token_expires_at` |
| `0010`–`0015` | 4-tier RBAC & `account_requests`, encrypted `user_profile_photos`, `location_departments.is_active`, username cooldown, `custom_permissions`, `staff_title` |
| `0016`–`0019` | `ticket_events`, `ticket_work_intervals` & pause/resume fields, 1h `auto_close_at` & `closure_reason`, `users.availability_status` |
| `0020`–`0025` | `reschedule_requests` & `scheduled_date`, `requesters` & `On-Behalf-Of`, `ticket_delegations`, `assets`, `task_categories` hierarchy/risk & ticket risk fields |
| `0026`–`0030` | `technician_schedules` & ticket link, `tickets.repair_started_at`, immutable `tickets.closed_at`, nullable `employees.email`/`requesters.email` + `NE-XXXX` partial indexes |
