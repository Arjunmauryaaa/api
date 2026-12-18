"""api imports: import_sessions + monitor setup state (needs_credentials)

Revision ID: c3d8f1a2e5b6
Revises: b7c1e2a9d3f4
Create Date: 2026-12-18 14:00:00
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "c3d8f1a2e5b6"
down_revision: Union[str, None] = "b7c1e2a9d3f4"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("monitors", sa.Column("setup_state", sa.String(length=24), nullable=False, server_default="ready"))
    op.add_column("monitors", sa.Column("setup_note", sa.Text(), nullable=True))
    op.add_column("monitors", sa.Column("setup_auth", postgresql.JSONB(astext_type=sa.Text()), nullable=True))
    op.create_index(
        "ix_monitors_needs_credentials", "monitors", ["workspace_id"],
        postgresql_where=sa.text("setup_state <> 'ready' AND archived_at IS NULL"),
    )
    op.create_table(
        "import_sessions",
        sa.Column("workspace_id", sa.UUID(), nullable=False),
        sa.Column("created_by", sa.UUID(), nullable=True),
        sa.Column("source_format", sa.String(length=24), nullable=False),
        sa.Column("source_name", sa.String(length=500), nullable=True),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("endpoint_count", sa.Integer(), nullable=False),
        sa.Column("candidates", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("meta", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("samples", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("secrets_encrypted", sa.Text(), nullable=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("committed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["created_by"], ["users.id"], name=op.f("fk_import_sessions_created_by_users"), ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], name=op.f("fk_import_sessions_workspace_id_workspaces"), ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_import_sessions")),
    )
    op.create_index(op.f("ix_import_sessions_workspace_id"), "import_sessions", ["workspace_id"], unique=False)
    op.create_index(op.f("ix_import_sessions_expires_at"), "import_sessions", ["expires_at"], unique=False)


def downgrade() -> None:
    op.drop_index(op.f("ix_import_sessions_expires_at"), table_name="import_sessions")
    op.drop_index(op.f("ix_import_sessions_workspace_id"), table_name="import_sessions")
    op.drop_table("import_sessions")
    op.drop_index("ix_monitors_needs_credentials", table_name="monitors")
    op.drop_column("monitors", "setup_auth")
    op.drop_column("monitors", "setup_note")
    op.drop_column("monitors", "setup_state")
