import uuid
from datetime import date, datetime, time
from decimal import Decimal

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    LargeBinary,
    Numeric,
    String,
    Text,
    Time,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin


class LocationDepartment(Base):
    __tablename__ = "location_departments"
    location_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("locations.id"), primary_key=True
    )
    department_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("departments.id"), primary_key=True
    )
    is_default: Mapped[bool] = mapped_column(Boolean, default=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)


class TaskCategory(Base, TimestampMixin):
    __tablename__ = "task_categories"
    __table_args__ = (
        CheckConstraint(
            "default_risk IS NULL OR default_risk IN ('Low', 'Medium', 'High', 'Critical')",
            name="ck_task_categories_default_risk",
        ),
        CheckConstraint(
            "parent_code IS NULL OR parent_code <> code",
            name="ck_task_categories_not_self_parent",
        ),
        Index("ix_task_categories_parent_code", "parent_code"),
    )

    code: Mapped[str] = mapped_column(String(50), primary_key=True)
    name: Mapped[str] = mapped_column(String(100), unique=True)
    parent_code: Mapped[str | None] = mapped_column(
        ForeignKey("task_categories.code", ondelete="RESTRICT"), nullable=True
    )
    default_risk: Mapped[str | None] = mapped_column(String(20), nullable=True)
    is_active: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default="true"
    )


class TicketCounter(Base):
    __tablename__ = "ticket_counters"
    month: Mapped[str] = mapped_column(String(4), primary_key=True)
    value: Mapped[int] = mapped_column(Integer)


class Ticket(Base, TimestampMixin):
    __tablename__ = "tickets"
    __mapper_args__ = {"eager_defaults": True}
    __table_args__ = (
        CheckConstraint(
            "status IN ('OPEN','PROG','RESL','CLSD')", name="ck_tickets_status"
        ),
        CheckConstraint(
            "mode IS NULL OR mode IN ('REM','SITE')", name="ck_tickets_mode"
        ),
        CheckConstraint(
            "duration IS NULL OR duration >= 0", name="ck_tickets_duration"
        ),
        CheckConstraint(
            "resolved_at IS NULL OR resolved_at >= started_at",
            name="ck_tickets_time_order",
        ),
        CheckConstraint(
            "date_finished IS NULL OR date_finished >= date_started",
            name="ck_tickets_dates",
        ),
        CheckConstraint(
            "status = 'OPEN' OR (started_at IS NOT NULL AND assigned_tech_id IS NOT NULL)",
            name="ck_tickets_started",
        ),
        CheckConstraint(
            "status NOT IN ('RESL','CLSD') OR (resolved_at IS NOT NULL AND duration IS NOT NULL AND mode IS NOT NULL AND date_finished IS NOT NULL)",
            name="ck_tickets_resolved",
        ),
        CheckConstraint(
            "service_cost IS NULL OR service_cost >= 0",
            name="ck_tickets_service_cost",
        ),
        CheckConstraint(
            "resolved_risk IS NULL OR resolved_risk IN ('Low', 'Medium', 'High', 'Critical')",
            name="ck_tickets_resolved_risk",
        ),
        CheckConstraint(
            "risk_source IS NULL OR risk_source IN ('explicit', 'inherited', 'missing', 'override')",
            name="ck_tickets_risk_source",
        ),
        ForeignKeyConstraint(
            ["location_id", "department_id"],
            ["location_departments.location_id", "location_departments.department_id"],
        ),
        Index("ix_tickets_status_created", "status", "created_at"),
        Index("ix_tickets_date_scope", "date_started", "company_id", "location_id"),
        Index("ix_tickets_task_finished", "task_code", "date_finished"),
        Index("ix_tickets_requester_id", "requester_id"),
        Index("ix_tickets_asset_id", "asset_id"),
        Index("ix_tickets_resolved_risk", "resolved_risk"),
        Index(
            "ix_tickets_auto_close_pending",
            "auto_close_at",
            postgresql_where=text("status = 'RESL' AND auto_close_at IS NOT NULL"),
        ),
        Index("ix_tickets_scheduled_date", "scheduled_date"),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    ticket_code: Mapped[str] = mapped_column(String(30), unique=True)
    employee_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("employees.id", ondelete="SET NULL"), nullable=True
    )
    requester_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("requesters.id"), nullable=True
    )
    reporter_employee_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("employees.id", ondelete="SET NULL"), nullable=True
    )
    reporter_name: Mapped[str | None] = mapped_column(String(150), nullable=True)
    creator_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    company_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("companies.id"))
    location_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("locations.id"))
    department_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("departments.id"))
    site_location: Mapped[str | None] = mapped_column(String(150), nullable=True)
    requester_name: Mapped[str] = mapped_column(String(150))
    requester_contact_enc: Mapped[str | None] = mapped_column(Text)
    reported_issue_code: Mapped[str | None] = mapped_column(
        ForeignKey("task_categories.code"), nullable=True
    )
    task_code: Mapped[str] = mapped_column(ForeignKey("task_categories.code"))
    description_enc: Mapped[str] = mapped_column(Text)
    diagnosis_enc: Mapped[str | None] = mapped_column(Text, nullable=True)
    resolution_notes_enc: Mapped[str | None] = mapped_column(Text, nullable=True)
    mode: Mapped[str | None] = mapped_column(String(20))
    month: Mapped[str] = mapped_column(String(30))
    date_started: Mapped[date] = mapped_column(Date)
    date_finished: Mapped[date | None] = mapped_column(Date)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    duration: Mapped[Decimal | None] = mapped_column(Numeric(10, 4))
    status: Mapped[str] = mapped_column(String(20), default="OPEN")
    assigned_tech_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    closure_token_hash: Mapped[str | None] = mapped_column(String(64))
    closure_token_expires_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    user_confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    closed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    historical_hash: Mapped[str | None] = mapped_column(String(64), unique=True)
    is_paused: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    paused_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    pause_reminder_30m_sent_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    pause_reminder_60m_sent_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    repair_started_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    active_labor_seconds: Mapped[int | None] = mapped_column(Integer, nullable=True)
    elapsed_seconds: Mapped[int | None] = mapped_column(Integer, nullable=True)
    auto_close_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    closure_reason: Mapped[str | None] = mapped_column(String(50), nullable=True)
    scheduled_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    visit_completed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    confirmed_by_employee_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("employees.id", ondelete="SET NULL"), nullable=True
    )
    confirmed_by_name: Mapped[str | None] = mapped_column(String(150), nullable=True)
    confirmed_via_delegation_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey(
            "ticket_delegations.id",
            ondelete="SET NULL",
            use_alter=True,
            name="tickets_confirmed_via_delegation_id_fkey",
        ),
        nullable=True,
    )
    asset_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("assets.id", ondelete="SET NULL"), nullable=True
    )
    service_cost: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    resolved_risk: Mapped[str | None] = mapped_column(String(20), nullable=True)
    risk_source: Mapped[str | None] = mapped_column(String(20), nullable=True)
    risk_overridden_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    risk_overridden_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )


class TicketTechnician(Base):
    __tablename__ = "ticket_technicians"
    ticket_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("tickets.id", ondelete="CASCADE"), primary_key=True
    )
    technician_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id"), primary_key=True
    )
    assigned_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    is_primary: Mapped[bool] = mapped_column(Boolean, default=False)


class TicketComment(Base, TimestampMixin):
    __tablename__ = "ticket_comments"
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    ticket_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("tickets.id", ondelete="CASCADE"), index=True
    )
    user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id"), nullable=True
    )
    author_name: Mapped[str | None] = mapped_column(String(100), nullable=True)
    author_role: Mapped[str | None] = mapped_column(
        String(20), default="it", nullable=True
    )
    body_enc: Mapped[str] = mapped_column(Text)
    is_internal: Mapped[bool] = mapped_column(Boolean, default=True)


class TicketAttachment(Base, TimestampMixin):
    __tablename__ = "ticket_attachments"
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    ticket_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("tickets.id", ondelete="CASCADE"), index=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    file_name: Mapped[str] = mapped_column(String(150))
    mime_type: Mapped[str] = mapped_column(String(100))
    file_size: Mapped[int] = mapped_column(Integer)
    content_enc: Mapped[bytes] = mapped_column(LargeBinary)


class MaintenancePlan(Base, TimestampMixin):
    __tablename__ = "maintenance_plans"
    __table_args__ = (
        UniqueConstraint(
            "location_id",
            "department_id",
            "task_code",
            "month_start",
            name="uq_maintenance_scope",
        ),
        CheckConstraint("expected_services > 0", name="ck_maintenance_expected"),
        CheckConstraint(
            "task_code IN ('PC-PMS','PRN-PMS')", name="ck_maintenance_task"
        ),
        CheckConstraint("due_date >= month_start", name="ck_maintenance_due"),
        ForeignKeyConstraint(
            ["location_id", "department_id"],
            ["location_departments.location_id", "location_departments.department_id"],
        ),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    location_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("locations.id"))
    department_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("departments.id"))
    task_code: Mapped[str] = mapped_column(ForeignKey("task_categories.code"))
    month_start: Mapped[date] = mapped_column(Date)
    due_date: Mapped[date] = mapped_column(Date)
    expected_services: Mapped[int] = mapped_column(Integer)


class TicketEvent(Base):
    __tablename__ = "ticket_events"
    __table_args__ = (
        Index("ix_ticket_events_ticket_created", "ticket_id", "created_at", "id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    ticket_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("tickets.id", ondelete="CASCADE"), nullable=False
    )
    actor_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    actor_name: Mapped[str] = mapped_column(String(150), nullable=False)
    actor_role: Mapped[str] = mapped_column(String(30), nullable=False)
    event_type: Mapped[str] = mapped_column(String(50), nullable=False)
    changes: Mapped[dict] = mapped_column(
        JSON().with_variant(JSONB(), "postgresql"),
        nullable=False,
        default=dict,
        server_default="{}",
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )


class TicketWorkInterval(Base):
    __tablename__ = "ticket_work_intervals"
    __table_args__ = (
        Index("ix_ticket_work_intervals_ticket", "ticket_id", "started_at"),
        Index(
            "uq_ticket_open_interval",
            "ticket_id",
            unique=True,
            postgresql_where=text("ended_at IS NULL"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    ticket_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("tickets.id", ondelete="CASCADE"), nullable=False
    )
    technician_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )
    ended_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    pause_reason: Mapped[str | None] = mapped_column(String(250), nullable=True)


class RescheduleRequest(Base):
    __tablename__ = "reschedule_requests"
    __table_args__ = (
        CheckConstraint(
            "status IN ('pending', 'approved', 'rejected', 'cancelled')",
            name="ck_reschedule_requests_status",
        ),
        Index("ix_reschedule_requests_status_created", "status", "created_at"),
        Index(
            "uq_reschedule_pending_ticket",
            "ticket_id",
            unique=True,
            postgresql_where=text("status = 'pending'"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    ticket_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("tickets.id", ondelete="CASCADE"), nullable=False
    )
    requester_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    assignee_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    original_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    proposed_date: Mapped[date] = mapped_column(Date, nullable=False)
    reason: Mapped[str | None] = mapped_column(String(250), nullable=True)
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="pending", server_default="pending"
    )
    decision_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    decision_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    decision_note: Mapped[str | None] = mapped_column(String(250), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )


class TicketDelegation(Base):
    __tablename__ = "ticket_delegations"
    __table_args__ = (
        CheckConstraint(
            "can_track = true OR can_confirm = true",
            name="ck_ticket_delegations_permission",
        ),
        CheckConstraint(
            "delegate_employee_id IS NOT NULL OR delegate_requester_id IS NOT NULL",
            name="ck_ticket_delegations_target",
        ),
        Index(
            "ix_ticket_delegations_ticket_delegate",
            "ticket_id",
            "delegate_employee_id",
        ),
        Index(
            "ix_ticket_delegations_delegate",
            "delegate_employee_id",
            "revoked_at",
        ),
        Index(
            "ix_ticket_delegations_delegate_requester",
            "delegate_requester_id",
            "revoked_at",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    ticket_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("tickets.id", ondelete="CASCADE"), nullable=False
    )
    requester_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("requesters.id", ondelete="SET NULL"), nullable=True
    )
    delegate_employee_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("employees.id", ondelete="CASCADE"), nullable=True
    )
    delegate_requester_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("requesters.id", ondelete="CASCADE"), nullable=True
    )
    can_track: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default="true"
    )
    can_confirm: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    expires_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    revoked_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    granted_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    granted_by_employee_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("employees.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )


class TaskCategoryEvent(Base):
    __tablename__ = "task_category_events"
    __table_args__ = (
        Index(
            "ix_task_category_events_code_created",
            "category_code",
            "created_at",
            "id",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    category_code: Mapped[str] = mapped_column(
        ForeignKey("task_categories.code", ondelete="CASCADE"), nullable=False
    )
    actor_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    actor_name: Mapped[str] = mapped_column(String(150), nullable=False)
    actor_role: Mapped[str] = mapped_column(String(30), nullable=False)
    event_type: Mapped[str] = mapped_column(String(50), nullable=False)
    changes: Mapped[dict] = mapped_column(
        JSON().with_variant(JSONB(), "postgresql"),
        nullable=False,
        default=dict,
        server_default="{}",
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )


class TechnicianSchedule(Base, TimestampMixin):
    __tablename__ = "technician_schedules"
    __table_args__ = (
        CheckConstraint(
            "status IN ('scheduled', 'completed', 'cancelled')",
            name="ck_technician_schedules_status",
        ),
        Index("ix_technician_schedules_date_status", "scheduled_date", "status"),
        Index("ix_technician_schedules_tech_date", "technician_id", "scheduled_date"),
        Index("ix_technician_schedules_ticket_id", "ticket_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    technician_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    location_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("locations.id", ondelete="CASCADE"), nullable=False
    )
    ticket_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("tickets.id", ondelete="SET NULL"), nullable=True
    )
    scheduled_date: Mapped[date] = mapped_column(Date, nullable=False)
    visit_type: Mapped[str] = mapped_column(
        String(40),
        nullable=False,
        default="Branch Visit",
        server_default="Branch Visit",
    )
    notes: Mapped[str | None] = mapped_column(String(500), nullable=True)
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="scheduled", server_default="scheduled"
    )
    created_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )


class PastJobRequest(Base, TimestampMixin):
    __tablename__ = "past_job_requests"
    __table_args__ = (
        CheckConstraint(
            "status IN ('pending', 'approved', 'rejected')",
            name="ck_past_job_requests_status",
        ),
        Index("ix_past_job_requests_status", "status"),
        Index("ix_past_job_requests_submitted_by", "submitted_by_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    employee_id: Mapped[str | None] = mapped_column(String(50), nullable=True)
    requester_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("requesters.id", ondelete="SET NULL"), nullable=True
    )
    requester_name: Mapped[str | None] = mapped_column(String(150), nullable=True)
    location_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("locations.id", ondelete="SET NULL"), nullable=True
    )
    department_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("departments.id", ondelete="SET NULL"), nullable=True
    )
    site_location: Mapped[str | None] = mapped_column(String(150), nullable=True)
    task_code: Mapped[str | None] = mapped_column(String(50), nullable=True)
    subcategory_code: Mapped[str | None] = mapped_column(String(50), nullable=True)
    mode: Mapped[str | None] = mapped_column(String(20), nullable=True)
    assigned_tech_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    date_started: Mapped[date | None] = mapped_column(Date, nullable=True)
    time_started: Mapped[time | None] = mapped_column(Time, nullable=True)
    date_finished: Mapped[date | None] = mapped_column(Date, nullable=True)
    time_finished: Mapped[time | None] = mapped_column(Time, nullable=True)
    description_enc: Mapped[str] = mapped_column(Text, nullable=False)
    resolution_notes_enc: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="pending", server_default="pending"
    )
    rejection_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    submitted_by_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    reviewed_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    approved_ticket_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("tickets.id", ondelete="SET NULL"), nullable=True
    )
