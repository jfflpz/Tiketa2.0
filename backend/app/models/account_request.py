import uuid
from datetime import datetime
from typing import Literal

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, String, Text, text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin

RequestableRole = Literal["intern", "it", "supervisor", "admin"]


class AccountRequest(Base, TimestampMixin):
    __tablename__ = "account_requests"
    __table_args__ = (
        CheckConstraint(
            "role IN ('intern', 'it', 'supervisor', 'admin')",
            name="ck_account_requests_role",
        ),
        CheckConstraint(
            "status IN ('pending', 'approved', 'rejected')",
            name="ck_account_requests_status",
        ),
        CheckConstraint(
            "request_type IN ('create', 'deactivate', 'role_change')",
            name="ck_account_requests_type",
        ),
        Index(
            "uq_pending_create_username",
            text("lower(username)"),
            unique=True,
            postgresql_where=text("status = 'pending' AND request_type = 'create'"),
        ),
        Index(
            "uq_pending_create_email",
            text("lower(email)"),
            unique=True,
            postgresql_where=text("status = 'pending' AND request_type = 'create'"),
        ),
        Index(
            "uq_pending_deactivate_target",
            "target_user_id",
            unique=True,
            postgresql_where=text("status = 'pending' AND request_type = 'deactivate'"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    request_type: Mapped[str] = mapped_column(
        String(20), nullable=False, default="create", server_default="create"
    )
    target_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    username: Mapped[str] = mapped_column(String(50), nullable=False, index=True)
    email: Mapped[str] = mapped_column(String(150), nullable=False, index=True)
    full_name: Mapped[str] = mapped_column(String(150), nullable=False)
    role: Mapped[str] = mapped_column(String(20), nullable=False)
    staff_title: Mapped[str | None] = mapped_column(String(80), nullable=True)
    department: Mapped[str | None] = mapped_column(String(100), nullable=True)
    location_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("locations.id", ondelete="SET NULL"),
        nullable=True,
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

    requester = relationship("User", foreign_keys=[requested_by_id])
    reviewer = relationship("User", foreign_keys=[reviewed_by_id])
    target_user = relationship("User", foreign_keys=[target_user_id])
    location = relationship("Location", foreign_keys=[location_id])
