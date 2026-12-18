"""api imports: request chaining (monitor setup step) + needs_input state

Revision ID: d4e9a7c2b1f0
Revises: c3d8f1a2e5b6
Create Date: 2026-12-18 18:00:00
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "d4e9a7c2b1f0"
down_revision: Union[str, None] = "c3d8f1a2e5b6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("monitors", sa.Column("setup_step", postgresql.JSONB(astext_type=sa.Text()), nullable=True))
    op.add_column("monitors", sa.Column("setup_step_encrypted", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("monitors", "setup_step_encrypted")
    op.drop_column("monitors", "setup_step")
