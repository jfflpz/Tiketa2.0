from datetime import date, datetime, time
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field, model_validator


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Login(Input):
    username: str = Field(min_length=1, max_length=150)
    password: str = Field(min_length=1, max_length=1024)


StaffRole = Literal["intern", "it", "admin", "supervisor"]
RequestableRole = Literal["intern", "it", "supervisor", "admin"]
AvailabilityStatus = Literal["available", "busy", "on_leave", "off_duty"]


class UserCreate(Input):
    username: str = Field(min_length=3, max_length=50, pattern=r"^[a-zA-Z0-9_.-]+$")
    email: EmailStr = Field(max_length=150)
    full_name: str = Field(min_length=2, max_length=150)
    role: StaffRole
    password: str = Field(min_length=12, max_length=128)
    staff_title: str | None = Field(default=None, min_length=2, max_length=80)
    department: str | None = Field(default=None, max_length=100)
    location_id: UUID | None = None


class UserUpdate(Input):
    full_name: str | None = Field(default=None, min_length=2, max_length=150)
    email: EmailStr | None = Field(default=None, max_length=150)
    role: StaffRole | None = None
    staff_title: str | None = Field(default=None, min_length=2, max_length=80)
    department: str | None = Field(default=None, max_length=100)
    location_id: UUID | None = None
    is_active: bool | None = None
    password: str | None = Field(default=None, min_length=12, max_length=128)
    custom_permissions: list[str] | None = Field(default=None)


class AdminResetPasswordRequest(Input):
    admin_current_password: str = Field(min_length=1)
    new_password: str = Field(min_length=12, max_length=128)
    confirm_password: str = Field(min_length=12, max_length=128)


class ChangePasswordRequest(Input):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=12, max_length=128)
    confirm_password: str = Field(min_length=12, max_length=128)


class EmailChangeRequest(Input):
    current_password: str = Field(min_length=1, max_length=128)
    new_email: EmailStr = Field(max_length=150)


class EmailChangeConfirm(Input):
    code: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")


class PasswordRecoveryRequest(Input):
    identifier: str = Field(min_length=1, max_length=150)


class PasswordRecoveryConfirm(Input):
    token: str = Field(min_length=16, max_length=256)
    new_password: str = Field(min_length=12, max_length=128)
    confirm_password: str = Field(min_length=12, max_length=128)


class AdminUsernameUpdateRequest(Input):
    username: str = Field(min_length=3, max_length=50, pattern=r"^[a-zA-Z0-9_.-]+$")
    acting_admin_password: str | None = Field(
        default=None, min_length=1, max_length=128
    )


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    username: str
    email: str
    full_name: str
    role: StaffRole
    staff_title: str | None = None
    department: str | None = None
    location_id: UUID | None = None
    is_active: bool
    closed_repairs: int = 0
    active_bench: int = 0
    avatar_url: str | None = None
    avatar_updated_at: datetime | None = None
    custom_permissions: list[str] = Field(default_factory=list)
    effective_permissions: list[str] = Field(default_factory=list)
    availability_status: AvailabilityStatus = "available"
    availability_note: str | None = None
    availability_updated_at: datetime | None = None
    availability_updated_by_id: UUID | None = None
    availability_updated_by_name: str | None = None

    @model_validator(mode="after")
    def fill_default_staff_title(self):
        if not self.staff_title:
            from app.core.permissions import DEFAULT_STAFF_TITLES

            self.staff_title = DEFAULT_STAFF_TITLES.get(self.role, "IT Staff")
        return self


class AvailabilityUpdate(Input):
    availability_status: AvailabilityStatus
    availability_note: str | None = Field(default=None, max_length=250)
    expected_updated_at: datetime | None = None


class StaffAvailabilityOut(BaseModel):
    id: UUID
    full_name: str
    role: StaffRole
    staff_title: str | None = None
    location_id: UUID | None = None
    availability_status: AvailabilityStatus = "available"
    availability_note: str | None = None
    availability_updated_at: datetime | None = None
    availability_updated_by_id: UUID | None = None
    availability_updated_by_name: str | None = None
    avatar_url: str | None = None


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class EmployeeInput(Input):
    employee_id: str = Field(min_length=1, max_length=50, pattern=r"^[0-9]{1,50}$")
    full_name: str = Field(min_length=2, max_length=150)
    email: EmailStr | None = Field(default=None, max_length=150)
    company_id: UUID
    location_id: UUID
    department_id: UUID
    is_active: bool = True


class EmployeeMatchInput(Input):
    employee_id: str = Field(
        min_length=1,
        max_length=50,
        pattern=r"^([0-9]{1,50}|[Nn][Ee]-[0-9]{4,})$",
    )
    email: EmailStr = Field(max_length=150)


class EmployeeScopeOut(BaseModel):
    full_name: str
    company_name: str
    location_name: str
    department_name: str


class EmployeeMatchOut(BaseModel):
    matched: bool = True
    match_token: str
    employee: EmployeeScopeOut


class CoworkerPreviewInput(Input):
    employee_id: str = Field(min_length=1, max_length=50, pattern=r"^[0-9]{1,50}$")
    match_token: str = Field(min_length=10, max_length=2048)


class CoworkerPreviewOut(BaseModel):
    found: bool = True
    employee_id: str
    employee: EmployeeScopeOut


class LocationObservationInput(Input):
    session_id: str = Field(min_length=1, max_length=64)
    latitude: float = Field(ge=-90.0, le=90.0)
    longitude: float = Field(ge=-180.0, le=180.0)
    accuracy: float = Field(ge=0.0)
    captured_at: datetime | None = None


class LocationObservationOut(BaseModel):
    observation_id: UUID
    status: str = "recorded"


class LocationDepartmentSummary(BaseModel):
    id: UUID
    code: str
    name: str
    active_tickets_count: int = 0


class HubSummaryOut(BaseModel):
    id: UUID
    code: str
    name: str
    open_count: int = 0
    in_progress_count: int = 0
    resolved_count: int = 0
    closed_this_month_count: int = 0
    total_active_count: int = 0
    top_issue_task_code: str | None = None
    top_issue_task_name: str | None = None
    top_issue_count: int = 0
    top_issue_window: str = "Last 30 Days"
    departments: list[LocationDepartmentSummary] = []


class ScopeInput(Input):
    location_id: UUID
    department_id: UUID


class TicketInput(Input):
    employee_id: str | None = Field(
        default=None, max_length=50, pattern=r"^[0-9]{1,50}$"
    )
    requester_id: UUID | None = None
    actual_requester_employee_id: str | None = Field(
        default=None, max_length=50, pattern=r"^[0-9]{1,50}$"
    )
    match_token: str | None = Field(default=None, max_length=1000)
    task_code: str = Field(min_length=1, max_length=50)
    subcategory_code: str | None = Field(default=None, max_length=50)
    reported_issue_code: str | None = Field(default=None, max_length=50)
    description: str = Field(min_length=10, max_length=20000)
    site_location: str | None = Field(default=None, max_length=150)
    observation_id: UUID | None = Field(default=None)
    asset_id: UUID | None = Field(default=None)


class QuickIntakeInput(TicketInput):
    description: str = Field(default="", max_length=20000)
    mode: Literal["REM", "SITE"] | None = None
    location_id: UUID | None = None
    department_id: UUID | None = None
    reporter_employee_id: str | None = Field(
        default=None, max_length=50, pattern=r"^[0-9]{1,50}$"
    )


class PastJobLogInput(Input):
    employee_id: str | None = Field(default=None, max_length=50)
    requester_id: UUID | None = None
    requester_name: str | None = Field(default=None, max_length=150)
    location_id: UUID | None = None
    department_id: UUID | None = None
    site_location: str | None = Field(default=None, max_length=150)
    task_code: str | None = Field(default=None, max_length=50)
    subcategory_code: str | None = Field(default=None, max_length=50)
    mode: Literal["REM", "SITE"] | None = None
    assigned_tech_id: UUID | None = None
    date_started: date | None = None
    time_started: time | None = None
    date_finished: date | None = None
    time_finished: time | None = None
    description: str = Field(default="", max_length=20000)
    resolution_notes: str | None = Field(default=None, max_length=20000)


class ServiceRecordUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    task_code: str | None = Field(default=None, max_length=50)
    subcategory_code: str | None = Field(default=None, max_length=50)
    resolved_risk: Literal["Low", "Medium", "High", "Critical"] | None = None
    mode: Literal["REM", "SITE"] | None = None
    description: str | None = Field(default=None, max_length=20000)
    diagnosis: str | None = Field(default=None, max_length=20000)
    resolution_notes: str | None = Field(default=None, max_length=20000)
    company_id: UUID | None = Field(default=None)
    location_id: UUID | None = Field(default=None)
    department_id: UUID | None = Field(default=None)
    requester_name: str | None = Field(default=None, max_length=150)
    site_location: str | None = Field(default=None, max_length=150)
    asset_id: UUID | None = Field(default=None)
    assigned_tech_id: UUID | None = Field(default=None)
    collaborator_ids: list[UUID] | None = Field(default=None)
    date_started: date | None = Field(default=None)
    time_started: time | None = Field(default=None)
    date_finished: date | None = Field(default=None)
    time_finished: time | None = Field(default=None)
    active_labor_seconds: int | None = Field(default=None, ge=0)
    service_cost: Decimal | None = Field(
        default=None, ge=0, max_digits=12, decimal_places=2
    )

    @model_validator(mode="after")
    def check_at_least_one_field_present(self):
        if not self.model_fields_set:
            raise ValueError("At least one service record field must be provided")
        if "task_code" in self.model_fields_set:
            if self.task_code is None or not self.task_code.strip():
                raise ValueError("task_code cannot be null or empty")
            self.task_code = self.task_code.strip().upper()
        if (
            "subcategory_code" in self.model_fields_set
            and self.subcategory_code is not None
        ):
            cleaned_sub = self.subcategory_code.strip().upper()
            self.subcategory_code = cleaned_sub if cleaned_sub else None
        if "diagnosis" in self.model_fields_set:
            if self.diagnosis is not None:
                cleaned = self.diagnosis.strip()
                self.diagnosis = cleaned if cleaned else None
        if "resolution_notes" in self.model_fields_set:
            if self.resolution_notes is not None:
                cleaned = self.resolution_notes.strip()
                self.resolution_notes = cleaned if cleaned else None
        if "company_id" in self.model_fields_set and self.company_id is None:
            raise ValueError("company_id cannot be null")
        if "location_id" in self.model_fields_set and self.location_id is None:
            raise ValueError("location_id cannot be null")
        if "department_id" in self.model_fields_set and self.department_id is None:
            raise ValueError("department_id cannot be null")
        if (
            "requester_name" in self.model_fields_set
            and self.requester_name is not None
        ):
            cleaned_req = self.requester_name.strip()
            self.requester_name = cleaned_req if cleaned_req else "Unspecified"
        for required_non_null in (
            "mode",
            "assigned_tech_id",
            "collaborator_ids",
            "date_started",
            "time_started",
            "date_finished",
            "time_finished",
            "active_labor_seconds",
        ):
            if (
                required_non_null in self.model_fields_set
                and getattr(self, required_non_null) is None
            ):
                raise ValueError(f"{required_non_null} cannot be null")
        return self


class AssignInput(Input):
    technician_id: UUID
    scheduled_date: date | None = None


class StatusInput(Input):
    status: Literal["PROG", "RESL", "CLSD"]
    mode: Literal["REM", "SITE"] | None = None
    task_code: str | None = None
    subcategory_code: str | None = None


class ClosureInput(Input):
    token: str | None = Field(default=None, max_length=100)
    remarks: str | None = Field(default=None, max_length=2000)


class ReopenInput(Input):
    reason: str = Field(min_length=5, max_length=2000)
    token: str | None = Field(default=None, max_length=100)


class TicketVerifyAccessInput(Input):
    ticket_code: str | None = Field(default=None, max_length=50)
    employee_id: str | None = Field(default=None, max_length=50)
    email: str | None = Field(default=None, max_length=150)
    token: str | None = Field(default=None, max_length=100)
    match_token: str | None = Field(default=None, max_length=1000)


class CommentInput(Input):
    body: str = Field(min_length=1, max_length=20000)
    is_internal: bool = True


class CommentOut(BaseModel):
    id: UUID
    body: str
    is_internal: bool
    user_id: UUID | None = None
    author_name: str | None = None
    author_role: str | None = None
    created_at: datetime


class PublicTicket(BaseModel):
    id: UUID
    ticket_code: str
    status: str
    created_at: datetime


class TicketOut(PublicTicket):
    id: UUID
    employee_id: UUID | None
    employee_id_number: str | None = None
    requester_id: UUID | None = None
    reporter_employee_id: UUID | None = None
    reporter_name: str | None = None
    creator_id: UUID | None
    company_id: UUID
    location_id: UUID
    department_id: UUID
    site_location: str | None = None
    requester_name: str
    reported_issue_code: str | None = None
    task_code: str
    description: str
    diagnosis: str | None = None
    resolution_notes: str | None = None
    mode: Literal["REM", "SITE"] | None
    month: str
    date_started: date
    date_finished: date | None
    started_at: datetime | None
    resolved_at: datetime | None
    time_started: time | None
    time_finished: time | None
    duration: Decimal | None
    assigned_tech_id: UUID | None
    technician_name: str | None = None
    collaborator_ids: list[UUID] = []
    updated_at: datetime
    user_confirmed_at: datetime | None
    transit_lag_days: float | None
    closure_url: str | None = None
    is_paused: bool = False
    paused_at: datetime | None = None
    active_labor_minutes: float | None = None
    elapsed_minutes: float | None = None
    auto_close_at: datetime | None = None
    closure_reason: str | None = None
    scheduled_date: date | None = None
    visit_completed_at: datetime | None = None
    confirmed_by_employee_id: UUID | None = None
    confirmed_by_name: str | None = None
    confirmed_via_delegation_id: UUID | None = None
    asset_id: UUID | None = None
    service_cost: Decimal | None = None
    parent_category_code: str | None = None
    resolved_risk: Literal["Low", "Medium", "High", "Critical"] | None = None
    risk_source: Literal["explicit", "inherited", "missing", "override"] | None = None
    risk_overridden_by_id: UUID | None = None
    risk_overridden_at: datetime | None = None
    claimed_at: datetime | None = None
    closed_at: datetime | None = None
    repair_started_at: datetime | None = None
    active_labor_seconds: int | None = None
    current_interval_started_at: datetime | None = None
    notification_status: (
        Literal["sent", "skipped_no_email", "delivery_failed"] | None
    ) = None


class PauseInput(Input):
    reason: str | None = Field(default=None, max_length=250)


class TicketVerifyAccessOut(BaseModel):
    authorized: bool
    access_token: str
    ticket: TicketOut
    can_close: bool = False
    can_reopen: bool = False


class PlanInput(ScopeInput):
    task_code: Literal["PC-PMS", "PRN-PMS"]
    month_start: date
    due_date: date
    expected_services: int = Field(ge=1, le=100000)

    @model_validator(mode="after")
    def dates(self):
        if (
            self.month_start.day != 1
            or self.due_date < self.month_start
            or self.due_date.strftime("%Y-%m") != self.month_start.strftime("%Y-%m")
        ):
            raise ValueError(
                "month_start must be first day; due_date must be in that month"
            )
        return self


class RepairNoteStepCreate(Input):
    position: int = Field(ge=0)
    text: str = Field(min_length=1, max_length=1000)


class RepairNoteStepOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    position: int
    text: str


class RepairNoteCreate(Input):
    title: str = Field(min_length=1, max_length=200)
    task_code: str = Field(min_length=1, max_length=50)
    symptom_and_fix: str = Field(min_length=1, max_length=10000)
    steps: list[str] = Field(default_factory=list, max_length=100)
    source_ticket_id: UUID | None = None


class RepairNoteUpdate(Input):
    expected_revision: int = Field(gt=0)
    title: str | None = Field(default=None, min_length=1, max_length=200)
    task_code: str | None = Field(default=None, min_length=1, max_length=50)
    symptom_and_fix: str | None = Field(default=None, min_length=1, max_length=10000)
    steps: list[str] | None = Field(default=None, max_length=100)


class RepairNoteOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    title: str
    task_code: str
    task_name: str
    symptom_and_fix: str
    author_id: UUID
    author_name: str
    updated_by_id: UUID
    updated_by_name: str
    source_ticket_id: UUID | None = None
    source_ticket_code: str | None = None
    revision: int
    created_at: datetime
    updated_at: datetime
    steps: list[RepairNoteStepOut] = []
    can_edit: bool = False


class RepairNoteListResponse(BaseModel):
    items: list[RepairNoteOut]
    total: int
    offset: int
    limit: int


class TicketChecklistStepCreate(Input):
    expected_checklist_revision: int = Field(gt=0)
    text: str = Field(min_length=1, max_length=1000)


class TicketChecklistStepUpdate(Input):
    expected_checklist_revision: int = Field(gt=0)
    text: str | None = Field(default=None, min_length=1, max_length=1000)
    completed: bool | None = None


class TicketChecklistStepOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    checklist_id: UUID
    position: int
    text: str
    completed: bool
    completed_at: datetime | None = None
    completed_by_id: UUID | None = None
    completed_by_name: str | None = None
    created_at: datetime
    updated_at: datetime


class TicketChecklistApplyRequest(Input):
    repair_note_id: UUID
    expected_note_revision: int = Field(gt=0)
    expected_checklist_revision: int | None = Field(default=None, ge=0)
    replace_existing: bool = False


class TicketChecklistOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID | None = None
    ticket_id: UUID
    source_repair_note_id: UUID | None = None
    source_revision: int | None = None
    guide_title_snapshot: str | None = None
    guide_task_code_snapshot: str | None = None
    guide_task_name_snapshot: str | None = None
    guide_body: str | None = None
    applied_by_id: UUID | None = None
    applied_by_name: str | None = None
    applied_at: datetime | None = None
    created_by_id: UUID | None = None
    updated_by_id: UUID | None = None
    revision: int = 0
    created_at: datetime | None = None
    updated_at: datetime | None = None
    steps: list[TicketChecklistStepOut] = []


class AccountRequestCreate(Input):
    request_type: Literal["create", "deactivate", "role_change"] = "create"
    target_user_id: UUID | None = None
    username: str | None = Field(
        default=None, min_length=3, max_length=50, pattern=r"^[a-zA-Z0-9_.-]+$"
    )
    email: EmailStr | None = Field(default=None, max_length=150)
    full_name: str | None = Field(default=None, min_length=2, max_length=150)
    role: RequestableRole | None = None
    staff_title: str | None = Field(default=None, min_length=2, max_length=80)
    location_id: UUID | None = None
    department: str | None = Field(default=None, max_length=100)

    @model_validator(mode="after")
    def validate_type_fields(self):
        if self.request_type == "create":
            if not self.email or not self.full_name or not self.role:
                raise ValueError(
                    "email, full_name, and role are required for create requests"
                )
        elif self.request_type == "deactivate":
            if not self.target_user_id:
                raise ValueError("target_user_id is required for deactivate requests")
        elif self.request_type == "role_change":
            if not self.target_user_id or not self.role:
                raise ValueError(
                    "target_user_id and role are required for role_change requests"
                )
        return self


class AccountRequestRejectInput(Input):
    rejection_reason: str = Field(min_length=3, max_length=500)


class AccountRequestOut(BaseModel):
    id: UUID
    request_type: Literal["create", "deactivate", "role_change"] = "create"
    target_user_id: UUID | None = None
    username: str
    email: str
    full_name: str
    role: str
    staff_title: str | None = None
    department: str | None = None
    location_id: UUID | None = None
    location_name: str | None = None
    status: Literal["pending", "approved", "rejected"]
    rejection_reason: str | None = None
    requested_by_id: UUID
    requester_name: str | None = None
    reviewed_by_id: UUID | None = None
    reviewer_name: str | None = None
    reviewed_at: datetime | None = None
    created_at: datetime
    temporary_password: str | None = None


class AccountRequestApprovalOut(BaseModel):
    request_type: Literal["create", "deactivate", "role_change"] = "create"
    user: UserOut
    temporary_password: str | None = None


class LocationCreate(Input):
    code: str = Field(min_length=1, max_length=20, pattern=r"^[A-Z0-9_-]+$")
    name: str = Field(min_length=1, max_length=100)
    address: str | None = Field(default=None, max_length=255)
    is_active: bool = True


class LocationUpdate(Input):
    code: str | None = Field(
        default=None, min_length=1, max_length=20, pattern=r"^[A-Z0-9_-]+$"
    )
    name: str | None = Field(default=None, min_length=1, max_length=100)
    address: str | None = Field(default=None, max_length=255)
    is_active: bool | None = None


class LocationOut(BaseModel):
    id: UUID
    code: str
    name: str
    address: str | None = None
    is_active: bool


class CompanyCreate(Input):
    code: str = Field(min_length=1, max_length=20, pattern=r"^[A-Z0-9_-]+$")
    name: str = Field(min_length=1, max_length=255)
    is_active: bool = True


class CompanyUpdate(Input):
    code: str | None = Field(
        default=None, min_length=1, max_length=20, pattern=r"^[A-Z0-9_-]+$"
    )
    name: str | None = Field(default=None, min_length=1, max_length=255)
    is_active: bool | None = None


class CompanyOut(BaseModel):
    id: UUID
    code: str
    name: str
    is_active: bool


class DepartmentCreate(Input):
    code: str = Field(min_length=1, max_length=20, pattern=r"^[A-Z0-9_-]+$")
    name: str = Field(min_length=1, max_length=100)
    is_active: bool = True


class DepartmentUpdate(Input):
    code: str | None = Field(
        default=None, min_length=1, max_length=20, pattern=r"^[A-Z0-9_-]+$"
    )
    name: str | None = Field(default=None, min_length=1, max_length=100)
    is_active: bool | None = None


class DepartmentOut(BaseModel):
    id: UUID
    code: str
    name: str
    is_active: bool


class LocationDepartmentUpdate(Input):
    is_active: bool | None = None
    is_default: bool | None = None


class TicketActivityOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    ticket_id: UUID
    actor_id: UUID | None = None
    actor_name: str
    actor_role: str
    event_type: str
    changes: dict = Field(default_factory=dict)
    created_at: datetime


class TicketActivityPage(BaseModel):
    total: int
    offset: int
    limit: int
    items: list[TicketActivityOut]


class LocationDepartmentOut(BaseModel):
    location_id: UUID
    department_id: UUID
    is_default: bool
    is_active: bool


class RescheduleRequestCreate(Input):
    proposed_date: date
    reason: str | None = Field(default=None, max_length=250)


class RescheduleDecisionInput(Input):
    decision: Literal["approve", "reject"]
    note: str | None = Field(default=None, max_length=250)


class RescheduleRequestOut(BaseModel):
    id: UUID
    ticket_id: UUID
    ticket_code: str
    requester_id: UUID
    requester_name: str
    assignee_id: UUID
    assignee_name: str
    original_date: date | None = None
    proposed_date: date
    reason: str | None = None
    status: Literal["pending", "approved", "rejected", "cancelled"]
    decision_by_id: UUID | None = None
    decision_by_name: str | None = None
    decision_at: datetime | None = None
    decision_note: str | None = None
    created_at: datetime


class RescheduleActionOut(BaseModel):
    mode: Literal["applied", "pending"]
    ticket_id: UUID
    scheduled_date: date | None = None
    request: RescheduleRequestOut | None = None


class VisitCompleteOut(BaseModel):
    ticket_id: UUID
    visit_completed_at: datetime


class CalendarAssignmentOut(BaseModel):
    ticket_id: UUID
    ticket_code: str
    status: str
    scheduled_date: date | None = None
    visit_completed_at: datetime | None = None
    assignee_id: UUID
    assignee_name: str
    assignee_avatar: str | None = None
    assignee_staff_title: str | None = None
    assignee_availability_status: AvailabilityStatus = "available"
    location_id: UUID
    location_name: str | None = None
    department_name: str | None = None
    company_name: str | None = None
    requestor_name: str | None = None
    task_code: str | None = None
    task_name: str | None = None
    mode: Literal["REM", "SITE"] | None = None
    resolved_risk: Literal["Low", "Medium", "High", "Critical"] | None = None
    date_started: date | None = None
    date_finished: date | None = None
    duration: float | None = None
    pending_reschedule_id: UUID | None = None
    pending_proposed_date: date | None = None


BranchScheduleStatus = Literal["scheduled", "completed", "cancelled"]


class BranchScheduleCreate(Input):
    technician_id: UUID
    location_id: UUID
    scheduled_date: date
    visit_type: str = Field(default="Branch Visit", min_length=2, max_length=40)
    notes: str | None = Field(default=None, max_length=500)
    company_id: UUID | None = None
    department_id: UUID | None = None
    employee_id: str | None = Field(
        default=None, max_length=50, pattern=r"^[0-9]{1,50}$"
    )
    requester_id: UUID | None = None
    reporter_employee_id: str | None = Field(
        default=None, max_length=50, pattern=r"^[0-9]{1,50}$"
    )
    requester_name: str | None = Field(default=None, max_length=150)
    task_code: str = Field(default="PC-PMS", min_length=1, max_length=50)
    subcategory_code: str | None = Field(default=None, max_length=50)
    mode: Literal["REM", "SITE"] = "SITE"
    description: str | None = Field(default=None, min_length=10, max_length=20000)
    asset_id: UUID | None = None
    create_ticket: bool = True


class BranchScheduleUpdate(Input):
    technician_id: UUID | None = None
    location_id: UUID | None = None
    scheduled_date: date | None = None
    visit_type: str | None = Field(default=None, min_length=2, max_length=40)
    notes: str | None = Field(default=None, max_length=500)
    status: BranchScheduleStatus | None = None


class BranchScheduleOut(BaseModel):
    id: UUID
    technician_id: UUID
    technician_name: str
    technician_avatar: str | None = None
    technician_staff_title: str | None = None
    technician_availability_status: AvailabilityStatus = "available"
    location_id: UUID
    location_name: str | None = None
    scheduled_date: date
    visit_type: str
    notes: str | None = None
    status: BranchScheduleStatus
    ticket_id: UUID | None = None
    ticket_code: str | None = None
    task_code: str | None = None
    task_name: str | None = None
    mode: Literal["REM", "SITE"] | None = None
    created_by_id: UUID | None = None
    created_by_name: str | None = None
    created_at: datetime


class CalendarResponse(BaseModel):
    date_from: date
    date_to: date
    undated_count: int
    assignments: list[CalendarAssignmentOut]
    staff: list[StaffAvailabilityOut]
    schedules: list[BranchScheduleOut] = Field(default_factory=list)


class NonEmployeeRequesterCreate(Input):
    full_name: str = Field(min_length=2, max_length=150)
    email: EmailStr | None = Field(default=None, max_length=150)
    external_ref: str | None = Field(default=None, max_length=80)
    is_id_pending: bool = False
    company_id: UUID
    location_id: UUID
    department_id: UUID


class RequesterOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    requester_type: Literal["employee", "nonemployee"]
    employee_record_id: UUID | None = None
    external_ref: str | None = None
    full_name: str
    email: str | None = None
    company_id: UUID
    location_id: UUID
    department_id: UUID
    is_active: bool
    is_id_pending: bool = False


class PromoteRequesterInput(Input):
    employee_id: str = Field(min_length=1, max_length=50, pattern=r"^[0-9]{1,50}$")
    full_name: str | None = Field(default=None, min_length=2, max_length=150)
    email: EmailStr | None = Field(default=None, max_length=150)
    company_id: UUID | None = None
    location_id: UUID | None = None
    department_id: UUID | None = None


class PromoteRequesterOut(BaseModel):
    requester: RequesterOut
    employee_id_number: str
    backfilled_tickets: int


class IncompleteSummaryOut(BaseModel):
    missing_email_employees: int
    missing_email_requesters: int
    unlinked_tickets: int
    unpromoted_nonemployees: int


class IncompleteEmailRecordOut(BaseModel):
    kind: Literal["employee", "nonemployee"]
    record_id: UUID
    identifier: str | None = None
    full_name: str
    company_name: str
    location_name: str
    department_name: str


class CompleteEmailInput(Input):
    kind: Literal["employee", "nonemployee"]
    record_id: UUID
    email: EmailStr = Field(max_length=150)


class LinkTicketRequesterInput(Input):
    ticket_id: UUID
    target_kind: Literal["employee", "requester"]
    target_id: UUID
    batch_matching_scope: bool = False


class LinkTicketRequesterOut(BaseModel):
    linked_count: int
    ticket_ids: list[UUID]
    requester_id: UUID
    employee_id: UUID | None = None
    requester_name: str


class ReassignTicketRequesterInput(Input):
    target_kind: Literal["employee", "requester"]
    target_id: UUID
    replace_reporter: bool = False
    grant_reporter_confirm: bool = False


class DelegationCreate(Input):
    delegate_employee_id: UUID | None = None
    delegate_employee_number: str | None = Field(default=None, max_length=50)
    delegate_requester_id: UUID | None = None
    delegate_external_ref: str | None = Field(default=None, max_length=50)
    can_track: bool = True
    can_confirm: bool = False
    expires_at: datetime | None = None

    @model_validator(mode="after")
    def validate_delegation(self):
        if (
            not self.delegate_employee_id
            and not self.delegate_employee_number
            and not self.delegate_requester_id
            and not self.delegate_external_ref
        ):
            raise ValueError(
                "delegate_employee_id, delegate_employee_number, delegate_requester_id, or delegate_external_ref is required"
            )
        if not self.can_track and not self.can_confirm:
            raise ValueError("At least one of can_track or can_confirm must be true")
        return self


class DelegationOut(BaseModel):
    id: UUID
    ticket_id: UUID
    requester_id: UUID | None = None
    delegate_employee_id: UUID | None = None
    delegate_employee_number: str | None = None
    delegate_requester_id: UUID | None = None
    delegate_external_ref: str | None = None
    delegate_type: Literal["employee", "nonemployee"] = "employee"
    delegate_name: str | None = None
    can_track: bool
    can_confirm: bool
    expires_at: datetime | None = None
    revoked_at: datetime | None = None
    granted_by_user_id: UUID | None = None
    granted_by_employee_id: UUID | None = None
    created_at: datetime


class ChronicLocationDepartmentGroup(BaseModel):
    company_id: UUID
    company: str
    location_id: UUID
    location: str
    department_id: UUID
    department: str
    total_tickets: int
    repeat_incidents: int
    completed_tickets: int
    dominant_task: str
    remote_resolution_pct: float | None = None


class ChronicRequesterPersonOut(BaseModel):
    identity_key: str
    identity_kind: Literal["employee", "nonemployee", "legacy_unverified"]
    is_verified_identity: bool
    requester_id: UUID | None = None
    employee_id: UUID | None = None
    requester_name: str
    total_tickets: int
    repeat_incidents: int
    dominant_task: str
    remote_resolution_pct: float | None = None
    training_suggestion: str
    location_departments: list[ChronicLocationDepartmentGroup]


class ChronicRequesterDrilldownResponse(BaseModel):
    date_from: date
    date_to: date
    all_time: bool
    threshold: int
    total: int
    offset: int
    limit: int
    reconciled_total_tickets: int
    items: list[ChronicRequesterPersonOut]


class ChronicRequesterTicketItem(BaseModel):
    id: UUID
    ticket_code: str
    task_code: str
    status: str
    mode: str | None = None
    date_started: date
    date_finished: date | None = None
    duration: Decimal | None = None
    company_id: UUID
    company: str
    location_id: UUID
    location: str
    department_id: UUID
    department: str
    requester_id: UUID | None = None
    employee_id: UUID | None = None
    requester_name: str
    reporter_name: str | None = None
    technician: str | None = None
    confirmed_by_name: str | None = None
    closure_reason: str | None = None
    created_at: datetime


class ChronicRequesterTicketPage(BaseModel):
    identity_key: str
    date_from: date
    date_to: date
    all_time: bool
    threshold: int
    total: int
    offset: int
    limit: int
    items: list[ChronicRequesterTicketItem]


AssetStatus = Literal["active", "maintenance", "retired"]


class AssetCreate(Input):
    asset_tag: str = Field(min_length=2, max_length=64)
    serial_number: str | None = Field(default=None, max_length=100)
    name: str = Field(min_length=2, max_length=150)
    asset_type: str = Field(min_length=2, max_length=50)
    manufacturer: str | None = Field(default=None, max_length=100)
    model: str | None = Field(default=None, max_length=120)
    company_id: UUID
    location_id: UUID
    department_id: UUID
    assigned_requester_id: UUID | None = None
    acquired_at: date | None = None
    acquisition_cost: Decimal | None = Field(
        default=None, ge=0, max_digits=12, decimal_places=2
    )
    warranty_expires_at: date | None = None
    status: AssetStatus = "active"

    @model_validator(mode="after")
    def normalize_and_validate(self):
        self.asset_tag = self.asset_tag.upper()
        self.asset_type = self.asset_type.lower()
        if self.serial_number is not None:
            self.serial_number = self.serial_number.upper() or None
        if (
            self.acquired_at is not None
            and self.warranty_expires_at is not None
            and self.warranty_expires_at < self.acquired_at
        ):
            raise ValueError("warranty_expires_at cannot precede acquired_at")
        return self


class AssetUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    asset_tag: str | None = Field(default=None, min_length=2, max_length=64)
    serial_number: str | None = Field(default=None, max_length=100)
    name: str | None = Field(default=None, min_length=2, max_length=150)
    asset_type: str | None = Field(default=None, min_length=2, max_length=50)
    manufacturer: str | None = Field(default=None, max_length=100)
    model: str | None = Field(default=None, max_length=120)
    company_id: UUID | None = None
    location_id: UUID | None = None
    department_id: UUID | None = None
    assigned_requester_id: UUID | None = None
    acquired_at: date | None = None
    acquisition_cost: Decimal | None = Field(
        default=None, ge=0, max_digits=12, decimal_places=2
    )
    warranty_expires_at: date | None = None
    status: AssetStatus | None = None
    is_active: bool | None = None

    @model_validator(mode="after")
    def validate_fields(self):
        if not self.model_fields_set:
            raise ValueError("At least one asset field must be provided")
        for req_field in (
            "asset_tag",
            "name",
            "asset_type",
            "company_id",
            "location_id",
            "department_id",
            "status",
            "is_active",
        ):
            if req_field in self.model_fields_set and getattr(self, req_field) is None:
                raise ValueError(f"{req_field} cannot be null")
        if self.asset_tag is not None:
            self.asset_tag = self.asset_tag.upper()
        if self.asset_type is not None:
            self.asset_type = self.asset_type.lower()
        if "serial_number" in self.model_fields_set and self.serial_number is not None:
            self.serial_number = self.serial_number.upper() or None
        return self


class AssetOut(BaseModel):
    id: UUID
    asset_tag: str
    serial_number: str | None = None
    name: str
    asset_type: str
    manufacturer: str | None = None
    model: str | None = None
    company_id: UUID
    company_name: str | None = None
    location_id: UUID
    location_name: str | None = None
    department_id: UUID
    department_name: str | None = None
    assigned_requester_id: UUID | None = None
    assigned_requester_name: str | None = None
    acquired_at: date | None = None
    acquisition_cost: Decimal | None = None
    warranty_expires_at: date | None = None
    status: AssetStatus
    is_active: bool
    created_at: datetime
    updated_at: datetime


class AssetServiceRecordOut(BaseModel):
    ticket_id: UUID
    ticket_code: str
    task_code: str
    reported_issue_code: str | None = None
    status: str
    mode: str | None = None
    date_started: date
    date_finished: date | None = None
    duration: Decimal | None = None
    service_cost: Decimal | None = None
    requester_name: str
    technician_name: str | None = None
    created_at: datetime


class AssetServiceHistoryOut(BaseModel):
    asset: AssetOut
    total_tickets: int
    completed_tickets: int
    known_cost_ticket_count: int
    total_known_service_cost: Decimal | None = None
    total_labor_hours: Decimal | None = None
    offset: int
    limit: int
    items: list[AssetServiceRecordOut]


class AssetServiceAgeItemOut(BaseModel):
    asset_id: UUID
    asset_tag: str
    serial_number: str | None = None
    name: str
    asset_type: str
    status: AssetStatus
    company_id: UUID
    company_name: str | None = None
    location_id: UUID
    location_name: str | None = None
    department_id: UUID
    department_name: str | None = None
    acquired_at: date | None = None
    age_known: bool
    age_days: int | None = None
    age_months: float | None = None
    acquisition_cost: Decimal | None = None
    ticket_count: int
    completed_ticket_count: int
    known_labor_hours: Decimal | None = None
    known_service_cost: Decimal | None = None
    known_cost_ticket_count: int
    missing_cost_ticket_count: int
    first_service_date: date | None = None
    last_service_date: date | None = None
    data_gaps: list[str]


class AssetServiceAgeSummaryOut(BaseModel):
    total_assets: int
    assets_with_known_age: int
    assets_with_unknown_age: int
    assets_with_tickets: int
    assets_without_tickets: int
    assets_with_known_acquisition_cost: int
    assets_with_unknown_acquisition_cost: int
    total_tickets: int
    total_completed_tickets: int
    unlinked_tickets_in_window: int
    total_known_labor_hours: Decimal | None = None
    total_known_service_cost: Decimal | None = None
    known_service_cost_tickets: int
    missing_service_cost_tickets: int


class AssetServiceAgeReportResponse(BaseModel):
    date_from: date
    date_to: date
    all_time: bool
    as_of: date
    units: dict[str, str]
    total: int
    offset: int
    limit: int
    summary: AssetServiceAgeSummaryOut
    items: list[AssetServiceAgeItemOut]


RiskLevel = Literal["Low", "Medium", "High", "Critical"]
CategorySeverity = Literal["Low", "Medium", "High"]
RiskSource = Literal["explicit", "inherited", "missing"]


class CategoryCreate(Input):
    code: str = Field(min_length=2, max_length=50, pattern=r"^[A-Za-z0-9-]+$")
    name: str = Field(min_length=2, max_length=100)
    parent_code: str | None = Field(
        default=None, min_length=2, max_length=50, pattern=r"^[A-Za-z0-9-]+$"
    )
    default_risk: CategorySeverity | None = None

    @model_validator(mode="after")
    def normalize_codes(self):
        self.code = self.code.upper()
        if self.parent_code is not None:
            self.parent_code = self.parent_code.upper()
        return self


class CategoryUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    name: str | None = Field(default=None, min_length=2, max_length=100)
    parent_code: str | None = Field(
        default=None, min_length=2, max_length=50, pattern=r"^[A-Za-z0-9-]+$"
    )
    default_risk: CategorySeverity | None = None
    is_active: bool | None = None

    @model_validator(mode="after")
    def validate_fields(self):
        if not self.model_fields_set:
            raise ValueError("At least one category field must be provided")
        for req_field in ("name", "is_active"):
            if req_field in self.model_fields_set and getattr(self, req_field) is None:
                raise ValueError(f"{req_field} cannot be null")
        if "parent_code" in self.model_fields_set and self.parent_code is not None:
            self.parent_code = self.parent_code.upper()
        return self


class CategoryOut(BaseModel):
    code: str
    name: str
    parent_code: str | None = None
    default_risk: RiskLevel | None = None
    effective_risk: RiskLevel | None = None
    risk_source: RiskSource
    is_active: bool
    created_at: datetime
    updated_at: datetime


class CategoryTreeNodeOut(CategoryOut):
    children: list[CategoryOut] = []


class CategoryEventOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    category_code: str
    actor_id: UUID | None = None
    actor_name: str
    actor_role: str
    event_type: str
    changes: dict
    created_at: datetime


class ClassificationSubcategoryRow(BaseModel):
    code: str
    name: str
    total_tickets: int
    risk_breakdown: dict[str, int]


class ClassificationCategoryRow(BaseModel):
    code: str
    name: str
    total_tickets: int
    direct_parent_tickets: int
    subcategory_tickets: int
    risk_breakdown: dict[str, int]
    subcategories: list[ClassificationSubcategoryRow]


class ClassificationRiskReportResponse(BaseModel):
    date_from: date
    date_to: date
    all_time: bool
    total_tickets: int
    overridden_tickets: int
    risk_totals: dict[str, int]
    categories: list[ClassificationCategoryRow]


class EmployeeProfileRequestCreate(Input):
    employee_id: str | None = Field(default=None, max_length=50)
    is_id_pending: bool = False
    full_name: str = Field(min_length=2, max_length=150)
    email: EmailStr | None = Field(default=None, max_length=150)
    company_id: UUID
    location_id: UUID
    department_id: UUID

    @model_validator(mode="after")
    def validate_id_or_pending(self) -> "EmployeeProfileRequestCreate":
        clean_id = (self.employee_id or "").strip() or None
        if self.is_id_pending:
            if clean_id is not None:
                raise ValueError(
                    "Leave Employee ID empty when Employee ID is not declared yet"
                )
            self.employee_id = None
            return self
        if not clean_id or not clean_id.isdigit() or not (1 <= len(clean_id) <= 50):
            raise ValueError(
                "Employee ID must consist only of 1–50 numbers, or mark ID as pending"
            )
        self.employee_id = clean_id
        return self


class EmployeeProfileRequestRejectInput(Input):
    rejection_reason: str = Field(min_length=3, max_length=500)


class EmployeeProfileRequestOut(BaseModel):
    id: UUID
    employee_id: str | None = None
    is_id_pending: bool = False
    full_name: str
    email: str | None = None
    company_id: UUID
    company_name: str = ""
    location_id: UUID
    location_name: str = ""
    department_id: UUID
    department_name: str = ""
    status: Literal["pending", "approved", "rejected"]
    rejection_reason: str | None = None
    requested_by_id: UUID
    requester_name: str | None = None
    reviewed_by_id: UUID | None = None
    reviewer_name: str | None = None
    reviewed_at: datetime | None = None
    approved_employee_id: UUID | None = None
    approved_requester_id: UUID | None = None
    created_at: datetime


class DuplicateMatchItem(BaseModel):
    kind: Literal["employee", "nonemployee"]
    record_id: UUID
    requester_id: UUID | None = None
    identifier: str | None = None
    full_name: str
    company_name: str = ""
    location_name: str = ""
    department_name: str = ""
    match_reason: str
    score: int
    is_id_pending: bool = False


class AutoCreateUnlinkedOut(BaseModel):
    created_requesters: int
    linked_to_existing: int
    linked_tickets: int
    skipped_placeholders: int
    skipped_ambiguous: int
    duplicate_candidates_found: int


class DuplicateCandidateParty(BaseModel):
    requester_id: UUID
    requester_type: Literal["employee", "nonemployee"]
    identifier: str | None = None
    full_name: str
    email: str | None = None
    company_id: UUID
    location_id: UUID
    department_id: UUID
    company_name: str = ""
    location_name: str = ""
    department_name: str = ""
    is_id_pending: bool = False
    ticket_count: int = 0


class DuplicatePairOut(BaseModel):
    source: DuplicateCandidateParty
    target: DuplicateCandidateParty
    reason: str
    score: int
    can_swap: bool


class MergeRequestersInput(Input):
    source_requester_id: UUID
    target_requester_id: UUID


class MergeRequestersOut(BaseModel):
    target: RequesterOut
    merged_tickets: int
    merged_assets: int
    merged_delegations: int
    merged_past_jobs: int


class RequesterMergeLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    source_requester_id: UUID | None = None
    source_identifier: str | None = None
    source_full_name: str
    target_requester_id: UUID | None = None
    target_identifier: str | None = None
    target_full_name: str
    merged_tickets: int
    merged_assets: int
    merged_delegations: int
    merged_past_jobs: int
    email_recovered: bool
    merged_by_id: UUID | None = None
    merged_by_name: str
    created_at: datetime


class PastJobRequestRejectInput(Input):
    rejection_reason: str = Field(min_length=3, max_length=500)


class PastJobRequestOut(BaseModel):
    id: UUID
    employee_id: str | None = None
    requester_id: UUID | None = None
    requester_name: str | None = None
    location_id: UUID | None = None
    location_name: str = ""
    department_id: UUID | None = None
    department_name: str = ""
    site_location: str | None = None
    task_code: str | None = None
    task_name: str = ""
    subcategory_code: str | None = None
    mode: Literal["REM", "SITE"] | None = None
    assigned_tech_id: UUID | None = None
    technician_name: str | None = None
    date_started: date | None = None
    time_started: time | None = None
    date_finished: date | None = None
    time_finished: time | None = None
    description: str = ""
    resolution_notes: str | None = None
    status: Literal["pending", "approved", "rejected"]
    rejection_reason: str | None = None
    submitted_by_id: UUID
    submitter_name: str | None = None
    reviewed_by_id: UUID | None = None
    reviewer_name: str | None = None
    reviewed_at: datetime | None = None
    approved_ticket_id: UUID | None = None
    approved_ticket_code: str | None = None
    created_at: datetime
