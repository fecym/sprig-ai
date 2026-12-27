"""allow optional username

Revision ID: 4a1a18af3ec7
Revises: 49744566f100
Create Date: 2026-12-27 19:21:36.607077
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op


revision: str = "4a1a18af3ec7"
down_revision: str | Sequence[str] | None = "49744566f100"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """允许手机号注册用户没有用户名。"""
    op.alter_column(
        "users",
        "username",
        existing_type=sa.String(length=50),
        nullable=True,
    )


def downgrade() -> None:
    """回滚前需要先补齐所有用户名，否则无法恢复 NOT NULL。"""
    op.alter_column(
        "users",
        "username",
        existing_type=sa.String(length=50),
        nullable=False,
    )
