# System Architecture & Identity Governance

**System:** Tiketa 2.0  
**Status:** Production-Synchronized (`0030_nullable_email_and_ne_ref`)

---

## 1. High-Level Architectural Topology

```mermaid
flowchart TD
    subgraph ClientLayer ["Client Layer (React 18 SPA + Vite + Strict TypeScript + Tailwind CSS)"]
        Kiosk["Public Employee Kiosk (/report)<br/>Numeric ID (1042) or NE-0001 + Email Match<br/>On-Behalf-Of Preview, Track Code, 72h Verify & Chat"]
        Ops["IT Operations & Workbench (/dashboard, /tickets, /workbench, /calendar, /joblogs)<br/>Live Repair Stopwatch, SOP Checklists, Branch Schedules, Historical Linking"]
        AdminViews["Governance, Assets & Reports (/assets, /categories, /team, /terminals, /reports)<br/>Asset Registry, Risk Catalog, Incomplete Credentials, 8+2 Reports & XLSX/PPTX"]
    end

    subgraph Gateway ["Nginx Reverse Proxy (:80 / :443)"]
        Proxy["TLS 1.3 + Static Vite dist + API Proxy"]
    end

    subgraph BackendAPI ["FastAPI Async Engine (:8000)"]
        AuthModule["Argon2id + Dual JWT + Token Versioning"]
        TicketEngine["Ticket State Machine (OPEN -> PROG -> RESL -> CLSD) + 1h Auto-Close Worker"]
        DirectoryEngine["Employee & NE-XXXX Directory + Incomplete Credentials Self-Healing"]
        AnalyticsEngine["Pandas Turnaround, Transit Lag, Asset Age & Risk Reports"]
    end

    subgraph DataLayer ["Data & Cache Layer"]
        Postgres[("PostgreSQL 16 (28 Tables)<br/>AES-256-GCM Encrypted Notes/Attachments")]
        RedisDB[("Redis 7<br/>Token Revocation, Rate Limits, Match Cooldowns & Queue Cache")]
    end

    Kiosk --> Proxy
    Ops --> Proxy
    AdminViews --> Proxy
    Proxy --> BackendAPI
    BackendAPI --> Postgres
    BackendAPI --> RedisDB
```

---

## 2. Core Identity & Operational Pillars

### Pillar 1: Zero-Account Workforce Kiosk (`/report`) — ADR-002
- Field employees (cashiers, mechanics, conductors, dispatchers) **never log in or manage passwords**.
- Kiosk matching (`POST /api/v1/employees/match`) accepts either **numeric HR IDs** (`^[0-9]{1,50}$`, preserving leading zeros, e.g. `1042` / `001042`) or **Non-Employee Refs** (`NE-0001`+) paired with their registered email and an `X-Kiosk-Session-ID`.
- Matched profiles **hard-lock Company, Location, and Department** and issue a cryptographic `match_token` for ticket submission, On-Behalf-Of coworker previews, and `My Tickets` retrieval.
- Spray lockouts exempt production loopback callers (`127.0.0.1`, `::1`, `unknown`) behind Tailscale Funnel while still enforcing per-session and per-IP+ID limits.

### Pillar 2: 4-Tier RBAC + Granular Permissions & Two-Person Governance
- Authenticated `users.role` supports 4 roles (`intern`, `it`, `supervisor`, `admin`) plus 9 per-user `custom_permissions` keys (`backend/app/core/permissions.py`).
- Account creation and deactivation enforce **two-person governance**: Admin creates proposals (`POST /api/v1/account-requests`), while Supervisor approves or rejects (`POST /api/v1/account-requests/{id}/approve|reject`). Direct `POST /admin/users` creation and `is_active=false` deactivation are blocked (`HTTP 403`).
- See [`USER-ACCESS-MATRIX.md`](./USER-ACCESS-MATRIX.md) for the complete screen and endpoint matrix.

### Pillar 3: Resilient Email & Self-Healing Directory (EP3)
- `employees.email` and `requesters.email` are nullable so imported HR/crew records with missing emails do not block directory seeding or ticket resolution (`RESL`).
- SMTP delivery runs post-commit with explicit `notification_status` (`sent`, `skipped_no_email`, `delivery_failed`), while the **Incomplete Credentials** banner & drawer guide `it`/`supervisor`/`admin` staff to fill blank emails and link unlinked historical job logs (`requester_id IS NULL`).
- Bulk imports run via developer/admin CLI scripts (`backend/scripts/seed_directory.py`, `seed_historical_logs.py`) rather than browser uploaders (ADR-004).

---

## 3. Frontend Modular State & Component Architecture

The Zustand store ([`frontend/src/store/useAppStore.ts`](../../frontend/src/store/useAppStore.ts)) composes **10 domain slices** defined in `frontend/src/store/slices/`:

| Slice File | Interface | Primary Responsibility |
| :--- | :--- | :--- |
| `slices/uiSlice.ts` | `UISlice` | View navigation (`activeView`), URL sync, sidebar collapse, active hub, `light`/`dark` theme, and toast queue. |
| `slices/authSlice.ts` | `AuthSlice` | Staff login/hydration/logout (`logoutToKiosk`), session verification, and modal controls. |
| `slices/ticketQueueSlice.ts` | `TicketQueueSlice` | Staff queue fetching, priority sorting, drawer inspection, focused workbench ticket, and queue filters. |
| `slices/ticketOperationsSlice.ts` | `TicketOperationsSlice` | Quick intake, claim, assign, `startRepairApi`, pause/resume intervals, mode/task/diagnosis updates, `RESL` toast handling, comments. |
| `slices/publicIntakeSlice.ts` | `PublicIntakeSlice` | Public kiosk matching (`1042` & `NE-0001`), coworker preview, GPS observation, submission, tracking receipt. |
| `slices/notesSlice.ts` | `NotesSlice` | Saved Repair Notes library and per-ticket SOP checklist steps (`PROG` enforcement). |
| `slices/reportsSlice.ts` | `ReportsSlice` | Executive KPIs, 8 Standard Reports + extended reports, XLSX/PPTX exports, and `resetReportsState()`. |
| `slices/teamSlice.ts` | `TeamSlice` | IT specialists roster, availability statuses, verified employees, `NE` non-employees, promotion API, dictionaries. |
| `slices/ticketVerificationSlice.ts` | `TicketVerificationSlice` | Closure token verification, `My Tickets`, closure confirm/reopen (72h window), share links, and ticket delegations. |
| `slices/calendarSlice.ts` | `CalendarSlice` | Shared calendar fetch, branch schedule CRUD (`technician_schedules`), and ticket reschedule requests/decisions. |

---

## 4. Non-Negotiable Frontend Agent Invariants

1. **Zero Whole-Store Subscriptions:** Always select atomically (`useAppStore((s) => s.prop)`), never destructure `useAppStore()`.
2. **Async Lookup Race Guards:** Guard debounced lookups (`useEmployeeIntake`, `useQuickIntake`, drawers) with monotonic sequence counters (`useRef(0)`) and cancellation guards.
3. **Immediate Input Invalidation:** Editing an Employee ID or `NE` ref immediately invalidates verification state before debouncing; submission handlers remain blocked until re-verified.
4. **Session Invalidation on Logout:** `logoutToKiosk` calls `resetReportsState()` and resets ticket/session slices cleanly.
5. **Strict TypeScript & Automated Verification:** All frontend changes must pass `npm run type-check`, `npm test -- --run`, and `npm run build`; backend changes must pass `ruff check`, `ruff format --check`, `pytest`, and `python -m scripts.export_openapi --check`.
