"""trustworthy alerts (failure confirmation, check locations, flakiness), third-party dependencies, API keys

Revision ID: d4c7a1e9b305
Revises: e5f1c8d3a9b2
Create Date: 2026-12-18 23:00:00
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "d4c7a1e9b305"
down_revision: Union[str, None] = "e5f1c8d3a9b2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("monitors", sa.Column("confirm_failures", sa.Boolean(), server_default=sa.text("true"), nullable=False))
    op.add_column("monitors", sa.Column("confirm_pending_result_id", postgresql.UUID(as_uuid=True), nullable=True))
    op.add_column("monitors", sa.Column("confirm_pending_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("monitors", sa.Column("confirm_region", sa.String(64), nullable=True))
    op.add_column("monitors", sa.Column("flaky_count", sa.Integer(), server_default="0", nullable=False))
    op.add_column("monitors", sa.Column("last_flaky_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("monitors", sa.Column("dependency_key", sa.String(48), nullable=True))

    op.add_column("monitor_results", sa.Column("confirmation", sa.String(16), nullable=True))
    op.add_column("monitor_results", sa.Column("confirmation_region", sa.String(64), nullable=True))

    op.add_column("scheduled_jobs", sa.Column("region", sa.String(64), nullable=True))
    # Another change may also add a region to worker heartbeats; keep this idempotent.
    op.execute("ALTER TABLE worker_heartbeats ADD COLUMN IF NOT EXISTS region VARCHAR(64) NOT NULL DEFAULT 'primary'")

    op.create_table(
        "api_keys",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("workspaces.id", ondelete="CASCADE"),
                  nullable=False),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("prefix", sa.String(16), nullable=False),
        sa.Column("key_hash", sa.String(64), nullable=False, unique=True),
        sa.Column("scopes", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("projects.id", ondelete="CASCADE"),
                  nullable=True),
        sa.Column("created_by", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="SET NULL"),
                  nullable=True),
        sa.Column("last_used_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_api_keys_workspace_id", "api_keys", ["workspace_id"])


def downgrade() -> None:
    op.drop_index("ix_api_keys_workspace_id", table_name="api_keys")
    op.drop_table("api_keys")
    op.execute("ALTER TABLE worker_heartbeats DROP COLUMN IF EXISTS region")
    op.drop_column("scheduled_jobs", "region")
    op.drop_column("monitor_results", "confirmation_region")
    op.drop_column("monitor_results", "confirmation")
    for c in ("dependency_key", "last_flaky_at", "flaky_count", "confirm_region", "confirm_pending_at",
              "confirm_pending_result_id", "confirm_failures"):
        op.drop_column("monitors", c)
