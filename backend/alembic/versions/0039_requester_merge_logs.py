"""Add requester merge logs audit table and backfill historical merges

Revision ID: 0039_requester_merge_logs
Revises: 0038_provisional_emp_and_merge
Create Date: 2026-12-18 13:30:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0039_requester_merge_logs"
down_revision: str | None = "0038_provisional_emp_and_merge"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "requester_merge_logs",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column(
            "source_requester_id",
            postgresql.UUID(as_uuid=True),
            nullable=True,
        ),
        sa.Column("source_identifier", sa.String(length=80), nullable=True),
        sa.Column("source_full_name", sa.String(length=150), nullable=False),
        sa.Column(
            "target_requester_id",
            postgresql.UUID(as_uuid=True),
            nullable=True,
        ),
        sa.Column("target_identifier", sa.String(length=80), nullable=True),
        sa.Column("target_full_name", sa.String(length=150), nullable=False),
        sa.Column(
            "merged_tickets",
            sa.Integer(),
            nullable=False,
            server_default="0",
        ),
        sa.Column(
            "merged_assets",
            sa.Integer(),
            nullable=False,
            server_default="0",
        ),
        sa.Column(
            "merged_delegations",
            sa.Integer(),
            nullable=False,
            server_default="0",
        ),
        sa.Column(
            "merged_past_jobs",
            sa.Integer(),
            nullable=False,
            server_default="0",
        ),
        sa.Column(
            "email_recovered",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
        sa.Column("merged_by_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("merged_by_name", sa.String(length=150), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.ForeignKeyConstraint(
            ["source_requester_id"], ["requesters.id"], ondelete="SET NULL"
        ),
        sa.ForeignKeyConstraint(
            ["target_requester_id"], ["requesters.id"], ondelete="SET NULL"
        ),
        sa.ForeignKeyConstraint(["merged_by_id"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_requester_merge_logs_created_id",
        "requester_merge_logs",
        ["created_at", "id"],
        unique=False,
    )
    op.create_index(
        "ix_requester_merge_logs_source_id",
        "requester_merge_logs",
        ["source_requester_id"],
        unique=False,
    )

    # Backfill prior 1+ ticket merges recorded inside ticket_events.
    op.execute(
        """
        INSERT INTO requester_merge_logs (
            id,
            source_requester_id,
            source_identifier,
            source_full_name,
            target_requester_id,
            target_identifier,
            target_full_name,
            merged_tickets,
            merged_assets,
            merged_delegations,
            merged_past_jobs,
            email_recovered,
            merged_by_id,
            merged_by_name,
            created_at
        )
        SELECT
            (
                substr(md5(grouped.src_id_txt || ':' || COALESCE(grouped.tgt_id_txt, '') || ':' || to_char(grouped.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US')), 1, 8)
                || '-' || substr(md5(grouped.src_id_txt || ':' || COALESCE(grouped.tgt_id_txt, '') || ':' || to_char(grouped.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US')), 9, 4)
                || '-4' || substr(md5(grouped.src_id_txt || ':' || COALESCE(grouped.tgt_id_txt, '') || ':' || to_char(grouped.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US')), 14, 3)
                || '-a' || substr(md5(grouped.src_id_txt || ':' || COALESCE(grouped.tgt_id_txt, '') || ':' || to_char(grouped.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US')), 18, 3)
                || '-' || substr(md5(grouped.src_id_txt || ':' || COALESCE(grouped.tgt_id_txt, '') || ':' || to_char(grouped.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US')), 21, 12)
            )::uuid,
            sr.id,
            COALESCE(MAX(grouped.src_ref), sr.external_ref),
            COALESCE(MAX(grouped.prev_name), sr.full_name, 'Merged Duplicate'),
            tr.id,
            COALESCE(te.employee_id, tr.external_ref),
            COALESCE(tr.full_name, MAX(grouped.tgt_name), 'Primary Profile'),
            COUNT(*)::integer,
            0,
            0,
            0,
            false,
            grouped.actor_id,
            COALESCE(MAX(grouped.actor_name), 'System'),
            grouped.created_at
        FROM (
            SELECT
                te.changes->>'merged_from_requester_id' AS src_id_txt,
                te.changes->>'merged_from_ref' AS src_ref,
                te.changes->>'previous_requester_name' AS prev_name,
                te.changes->>'target_requester_id' AS tgt_id_txt,
                te.changes->>'target_full_name' AS tgt_name,
                te.actor_id,
                te.actor_name,
                te.created_at
            FROM ticket_events te
            WHERE te.event_type = 'requester_merged'
              AND (te.changes->>'merged_from_requester_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        ) grouped
        LEFT JOIN requesters sr ON sr.id = grouped.src_id_txt::uuid
        LEFT JOIN requesters tr ON grouped.tgt_id_txt ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' AND tr.id = grouped.tgt_id_txt::uuid
        LEFT JOIN employees te ON te.id = tr.employee_record_id
        GROUP BY grouped.src_id_txt, grouped.tgt_id_txt, grouped.created_at, grouped.actor_id, sr.id, sr.external_ref, sr.full_name, tr.id, tr.external_ref, tr.full_name, te.employee_id
        """
    )

    # Backfill prior 0-ticket deactivated duplicate non-employees that had no ticket_events rows.
    op.execute(
        """
        INSERT INTO requester_merge_logs (
            id,
            source_requester_id,
            source_identifier,
            source_full_name,
            target_requester_id,
            target_identifier,
            target_full_name,
            merged_tickets,
            merged_assets,
            merged_delegations,
            merged_past_jobs,
            email_recovered,
            merged_by_id,
            merged_by_name,
            created_at
        )
        SELECT
            (
                substr(md5('legacy-zero-ticket:' || r.id::text), 1, 8)
                || '-' || substr(md5('legacy-zero-ticket:' || r.id::text), 9, 4)
                || '-4' || substr(md5('legacy-zero-ticket:' || r.id::text), 14, 3)
                || '-a' || substr(md5('legacy-zero-ticket:' || r.id::text), 18, 3)
                || '-' || substr(md5('legacy-zero-ticket:' || r.id::text), 21, 12)
            )::uuid,
            r.id,
            r.external_ref,
            r.full_name,
            NULL,
            NULL,
            'Merged prior to audit log (0 tickets)',
            0,
            0,
            0,
            0,
            false,
            NULL,
            'System Backfill',
            r.updated_at
        FROM requesters r
        WHERE r.requester_type = 'nonemployee'
          AND r.is_active = false
          AND NOT EXISTS (
              SELECT 1 FROM requester_merge_logs m WHERE m.source_requester_id = r.id
          )
        """
    )


def downgrade() -> None:
    op.drop_index(
        "ix_requester_merge_logs_source_id", table_name="requester_merge_logs"
    )
    op.drop_index(
        "ix_requester_merge_logs_created_id", table_name="requester_merge_logs"
    )
    op.drop_table("requester_merge_logs")
