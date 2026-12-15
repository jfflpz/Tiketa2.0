# Tiketa 2.0 — In-Repository AI Context Router

This document serves as the primary routing guide for developers and AI agents working in this repository.

---

## 1. System Topology & Tech Stack
- **Backend Tier**: Python 3.12+ (FastAPI, SQLAlchemy 2.0 Async, AsyncPG, Pydantic v2, Redis 7, Pandas)
- **Frontend Tier**: React 18 SPA (Vite, Strict TypeScript 5+, TailwindCSS v3, Zustand, Recharts, Lucide Icons, PptxGenJS)
- **Database Tier**: PostgreSQL 16 Alpine (`28` normalized tables, Alembic migrations `0001`–`0030`) + Redis 7 Alpine
- **Containerization**: Docker Compose (`tiketa-backend`, `tiketa-postgres`, `tiketa-redis`)

---

## 2. Context Navigation Pointers
Direct your search to these targeted documentation modules:
- **Documentation Home**: `docs/README.md`
- **User Access Matrix (RBAC & Endpoints)**: `docs/01-Architecture/USER-ACCESS-MATRIX.md`
- **End-to-End User Guide & Workflow Flowcharts**: `docs/06-User-Guides/USER-GUIDE.md` & `docs/06-User-Guides/WORKFLOW-FLOWCHARTS.md`
- **System Architecture & Frontend 10-Slice Map**: `docs/01-Architecture/SYSTEM-ARCHITECTURE.md`
- **Database Schema, 28-Table ERD & 15 Canonical Fields**: `docs/02-Database/DATA-DICTIONARY.md`
- **REST API Contracts & Integration Map**: `docs/03-Contracts/OPENAPI-CONTRACTS.md` & `docs/03-Contracts/API-INTEGRATION-MAP.md`
- **Reporting Business Rules**: `docs/03-Contracts/REPORTING-RULES.md`
- **Standardized Testing & CI Quality Gate**: `docs/STANDARDIZED-TESTING.md`
- **Release History**: `CHANGELOG.md`
- **Developer Tooling & Scripts**:
  - One-Command Setup: `scripts/setup-local.ps1` (Windows) & `scripts/setup-local.sh` (macOS/Linux)
  - Pre-PR Verification: `scripts/pre-pr.ps1`
- **Standards & Deployment**: `docs/05-Standards/GIT-REBASE-WORKFLOW.md`, `docs/05-Standards/BACKEND-SETUP-GUIDE.md`, `docs/05-Standards/BACKEND-OPERATIONS.md`, `docs/DEPLOYMENT_RENDER_HOSTINGER.md`, `deploy/HOSTINGER_DEPLOYMENT.md`

---

## 3. Account & Ticket Intake Architecture (Current Post-EP3)
1. **Public/Intranet Intake (`/report`)**:
   - Terminal employees input numeric **Employee ID No.** (`^[0-9]{1,50}$`, e.g. `1042`, preserving leading zeros) **or** a **Non-Employee Ref** (`NE-0001`+).
   - Backend validates via `POST /api/v1/employees/match` (with `X-Kiosk-Session-ID` and non-null registered email check) and **hard-locks Company, Location, and Department**.
   - Supports **On-Behalf-Of** reporting with coworker verification preview (`POST /api/v1/employees/preview-coworker`).
   - Guarded against rapid-typing race conditions; submission blocked until active match returns a valid `match_token`.
2. **IT Walk-In / Viber Quick Intake**:
   - Staff open `QuickIntakeModal` from the header/overview/queue to look up HR IDs or `NE-xxxx` profiles, or auto-generate `NE-XXXX` non-employee profiles on `404` (`it`/`supervisor`/`admin`).
3. **Authenticated Roles & Two-Person Governance**:
   - 4 staff roles (`intern`, `it`, `supervisor`, `admin`) + 9 granular permission keys (`backend/app/core/permissions.py`).
   - Account creation (`intern`/`it`/`supervisor`) and deactivation go through two-person governance: Admin submits `POST /api/v1/account-requests`; Supervisor approves/rejects. Direct `POST /admin/users` is blocked (`403`).
   - `supervisor` has fleet visibility across Active Tickets, Job Logs, Assets, Terminals, Calendar, and Reports, plus reschedule & account approvals, while operational ticket mutations (`claim`, `start-repair`, `pause`/`resume`, `reopen`, `comments`, `checklists`) remain restricted.

---

## 4. Frontend State & Navigation Directives for AI Agents
For all frontend modifications, AI agents must consult [`docs/01-Architecture/SYSTEM-ARCHITECTURE.md`](01-Architecture/SYSTEM-ARCHITECTURE.md#3-frontend-modular-state--component-architecture):
1. **Zero Monoliths**: Keep `src/store/useAppStore.ts` lean; add state/actions only to the appropriate slice in `src/store/slices/`.
2. **Atomic Selectors Only**: Never destructure `useAppStore()`. Use atomic selectors `useAppStore((state) => state.prop)`.
3. **Async Race Guards**: In intake/kiosk and drawer forms, guard all async lookups with sequence refs and cleanup cancellation flags.
4. **Session Invalidation**: All logout actions must trigger `resetReportsState()` to cancel in-flight analytical queries.
