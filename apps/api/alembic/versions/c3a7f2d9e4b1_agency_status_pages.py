"""agency features: client status pages (updates, subscribers, notices) + scheduled client reports

Revision ID: c3a7f2d9e4b1
Revises: e5f1c8d3a9b2
Create Date: 2026-12-18 23:00:00
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "c3a7f2d9e4b1"
down_revision: Union[str, None] = "e5f1c8d3a9b2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

JSONB = postgresql.JSONB(astext_type=sa.Text())


def _base(table: str) -> list:
    return [
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("workspace_id", sa.UUID(), nullable=False),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], name=f"fk_{table}_workspace_id_workspaces", ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name=f"pk_{table}"),
    ]


def upgrade() -> None:
    op.create_table(
        "status_pages",
        *_base("status_pages"),
        sa.Column("client_id", sa.UUID(), nullable=False),
        sa.Column("enabled", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("enabled_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("slug", sa.String(length=60), nullable=False),
        sa.Column("title", sa.String(length=160), nullable=True),
        sa.Column("intro", sa.Text(), nullable=True),
        sa.Column("brand_color", sa.String(length=16), nullable=True),
        sa.Column("logo_url", sa.String(length=500), nullable=True),
        sa.Column("show_powered_by", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("components", JSONB, nullable=False, server_default=sa.text("'[]'::jsonb")),
        sa.Column("custom_domain", sa.String(length=253), nullable=True),
        sa.Column("domain_token", sa.String(length=64), nullable=True),
        sa.Column("domain_verified_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("domain_checked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("domain_error", sa.String(length=300), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.ForeignKeyConstraint(["client_id"], ["clients.id"], name="fk_status_pages_client_id_clients", ondelete="CASCADE"),
        sa.UniqueConstraint("client_id", name="uq_status_pages_client_id"),
        sa.UniqueConstraint("slug", name="uq_status_pages_slug"),
        sa.UniqueConstraint("custom_domain", name="uq_status_pages_custom_domain"),
    )
    op.create_index("ix_status_pages_workspace_id", "status_pages", ["workspace_id"])

    op.create_table(
        "status_page_updates",
        *_base("status_page_updates"),
        sa.Column("status_page_id", sa.UUID(), nullable=False),
        sa.Column("incident_id", sa.UUID(), nullable=True),
        sa.Column("thread_id", sa.UUID(), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("created_by", sa.UUID(), nullable=True),
        sa.Column("notified_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["status_page_id"], ["status_pages.id"], name="fk_status_page_updates_status_page_id_status_pages", ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["incident_id"], ["incidents.id"], name="fk_status_page_updates_incident_id_incidents", ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["created_by"], ["users.id"], name="fk_status_page_updates_created_by_users", ondelete="SET NULL"),
    )
    op.create_index("ix_status_page_updates_workspace_id", "status_page_updates", ["workspace_id"])
    op.create_index("ix_status_page_updates_status_page_id", "status_page_updates", ["status_page_id"])
    op.create_index("ix_status_page_updates_thread_id", "status_page_updates", ["thread_id"])

    op.create_table(
        "status_page_subscribers",
        *_base("status_page_subscribers"),
        sa.Column("status_page_id", sa.UUID(), nullable=False),
        sa.Column("email", sa.String(length=320), nullable=False),
        sa.Column("confirm_sent_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("confirmed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("unsubscribed_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["status_page_id"], ["status_pages.id"], name="fk_status_page_subscribers_status_page_id_status_pages", ondelete="CASCADE"),
        sa.UniqueConstraint("status_page_id", "email", name="uq_status_subscriber_page_email"),
    )
    op.create_index("ix_status_page_subscribers_workspace_id", "status_page_subscribers", ["workspace_id"])
    op.create_index("ix_status_page_subscribers_status_page_id", "status_page_subscribers", ["status_page_id"])

    op.create_table(
        "status_page_notices",
        *_base("status_page_notices"),
        sa.Column("status_page_id", sa.UUID(), nullable=False),
        sa.Column("key", sa.String(length=120), nullable=False),
        sa.ForeignKeyConstraint(["status_page_id"], ["status_pages.id"], name="fk_status_page_notices_status_page_id_status_pages", ondelete="CASCADE"),
        sa.UniqueConstraint("status_page_id", "key", name="uq_status_notice_page_key"),
    )
    op.create_index("ix_status_page_notices_workspace_id", "status_page_notices", ["workspace_id"])

    op.create_table(
        "client_report_schedules",
        *_base("client_report_schedules"),
        sa.Column("client_id", sa.UUID(), nullable=False),
        sa.Column("enabled", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("frequency", sa.String(length=8), nullable=False, server_default="monthly"),
        sa.Column("day", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("recipients", JSONB, nullable=False, server_default=sa.text("'[]'::jsonb")),
        sa.Column("next_run_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_sent_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_report_id", sa.UUID(), nullable=True),
        sa.Column("last_error", sa.Text(), nullable=True),
        sa.Column("created_by", sa.UUID(), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.ForeignKeyConstraint(["client_id"], ["clients.id"], name="fk_client_report_schedules_client_id_clients", ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["last_report_id"], ["reports.id"], name="fk_client_report_schedules_last_report_id_reports", ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["created_by"], ["users.id"], name="fk_client_report_schedules_created_by_users", ondelete="SET NULL"),
        sa.UniqueConstraint("client_id", name="uq_client_report_schedules_client_id"),
    )
    op.create_index("ix_client_report_schedules_workspace_id", "client_report_schedules", ["workspace_id"])
    op.create_index("ix_client_report_schedules_next_run_at", "client_report_schedules", ["next_run_at"])


def downgrade() -> None:
    op.drop_table("client_report_schedules")
    op.drop_table("status_page_notices")
    op.drop_table("status_page_subscribers")
    op.drop_table("status_page_updates")
    op.drop_table("status_pages")
