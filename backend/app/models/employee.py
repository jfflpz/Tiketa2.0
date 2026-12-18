import uuid
from datetime import datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    Text,
    text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin


class Employee(Base, TimestampMixin):
    __tablename__ = "employees"
    __table_args__ = (
        CheckConstraint(
            "employee_id ~ '^[0-9]{1,50}$'", name="ck_employees_numeric_id"
        ),
        ForeignKeyConstraint(
            ["location_id", "department_id"],
            ["location_departments.location_id", "location_departments.department_id"],
        ),
        Index(
            "uq_employees_email_not_null",
            "email",
            unique=True,
            postgresql_where=text("email IS NOT NULL"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    employee_id: Mapped[str] = mapped_column(
        String(50), unique=True, index=True, nullable=False
    )  # 1-50 ASCII digits, e.g., 1042
    full_name: Mapped[str] = mapped_column(String(150), nullable=False)
    email: Mapped[str | None] = mapped_column(String(150), nullable=True)
    company_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("companies.id"), nullable=False
    )
    location_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("locations.id"), nullable=False
    )
    department_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("departments.id"), nullable=False
    )

    is_active: Mapped[bool] = mapped_column(Boolean, default=True)

    company = relationship("Company", back_populates="employees")
    location = relationship("Location", back_populates="employees")
    department = relationship("Department", back_populates="employees")


class Requester(Base, TimestampMixin):
    __tablename__ = "requesters"
    __table_args__ = (
        CheckConstraint(
            "requester_type IN ('employee', 'nonemployee')",
            name="ck_requesters_type",
        ),
        Index(
            "uq_requesters_external_ref_not_null",
            "external_ref",
            unique=True,
            postgresql_where=text("external_ref IS NOT NULL"),
        ),
        Index(
            "uq_requesters_nonemp_email_not_null",
            "email",
            unique=True,
            postgresql_where=text(
                "requester_type = 'nonemployee' AND email IS NOT NULL"
            ),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    requester_type: Mapped[str] = mapped_column(String(20), nullable=False)
    employee_record_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("employees.id", ondelete="SET NULL"),
        unique=True,
        nullable=True,
    )
    external_ref: Mapped[str | None] = mapped_column(String(80), nullable=True)
    full_name: Mapped[str] = mapped_column(String(150), nullable=False, index=True)
    email: Mapped[str | None] = mapped_column(String(150), nullable=True, index=True)
    company_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("companies.id"), nullable=False
    )
    location_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("locations.id"), nullable=False
    )
    department_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("departments.id"), nullable=False
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default="true"
    )
    is_id_pending: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    created_by_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )


class EmployeeProfileRequest(Base, TimestampMixin):
    __tablename__ = "employee_requests"
    __table_args__ = (
        CheckConstraint(
            "(is_id_pending = true AND employee_id IS NULL) OR (is_id_pending = false AND employee_id ~ '^[0-9]{1,50}$')",
            name="ck_employee_requests_numeric_id",
        ),
        CheckConstraint(
            "status IN ('pending', 'approved', 'rejected')",
            name="ck_employee_requests_status",
        ),
        ForeignKeyConstraint(
            ["location_id", "department_id"],
            ["location_departments.location_id", "location_departments.department_id"],
        ),
        Index(
            "uq_pending_emp_req_employee_id",
            "employee_id",
            unique=True,
            postgresql_where=text("status = 'pending' AND employee_id IS NOT NULL"),
        ),
        Index(
            "uq_pending_emp_req_email",
            text("lower(email)"),
            unique=True,
            postgresql_where=text("status = 'pending' AND email IS NOT NULL"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    employee_id: Mapped[str | None] = mapped_column(
        String(50), nullable=True, index=True
    )
    is_id_pending: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    full_name: Mapped[str] = mapped_column(String(150), nullable=False)
    email: Mapped[str | None] = mapped_column(String(150), nullable=True, index=True)
    company_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("companies.id"), nullable=False
    )
    location_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("locations.id"), nullable=False
    )
    department_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("departments.id"), nullable=False
    )

    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="pending",
        server_default="pending",
        index=True,
    )
    rejection_reason: Mapped[str | None] = mapped_column(Text, nullable=True)

    requested_by_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )
    reviewed_by_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    approved_employee_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("employees.id", ondelete="SET NULL"),
        nullable=True,
    )
    approved_requester_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("requesters.id", ondelete="SET NULL"),
        nullable=True,
    )

    company = relationship("Company")
    location = relationship("Location")
    department = relationship("Department")
    requester = relationship("User", foreign_keys=[requested_by_id])
    reviewer = relationship("User", foreign_keys=[reviewed_by_id])
    approved_employee = relationship("Employee", foreign_keys=[approved_employee_id])
    approved_requester = relationship("Requester", foreign_keys=[approved_requester_id])


class RequesterMergeLog(Base):
    __tablename__ = "requester_merge_logs"
    __table_args__ = (
        Index("ix_requester_merge_logs_created_id", "created_at", "id"),
        Index("ix_requester_merge_logs_source_id", "source_requester_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    source_requester_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("requesters.id", ondelete="SET NULL"),
        nullable=True,
    )
    source_identifier: Mapped[str | None] = mapped_column(String(80), nullable=True)
    source_full_name: Mapped[str] = mapped_column(String(150), nullable=False)
    target_requester_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("requesters.id", ondelete="SET NULL"),
        nullable=True,
    )
    target_identifier: Mapped[str | None] = mapped_column(String(80), nullable=True)
    target_full_name: Mapped[str] = mapped_column(String(150), nullable=False)
    merged_tickets: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    merged_assets: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    merged_delegations: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    merged_past_jobs: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    email_recovered: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    merged_by_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    merged_by_name: Mapped[str] = mapped_column(String(150), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )
