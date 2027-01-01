"""add user token unique constraints

Revision ID: 78d44053898a
Revises: 4a1a18af3ec7
Create Date: 2027-01-01 16:37:07.446649

单账号单会话需要数据库层也保证：
- 一个 user_id 最多一条 user_tokens 记录；
- jti 全局唯一。
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "78d44053898a"
down_revision: str | Sequence[str] | None = "4a1a18af3ec7"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """清理历史重复会话，并创建 user_id / jti 唯一约束。"""
    # 迁移前旧代码没有数据库唯一约束。如果某个环境存在同一用户多条 token，
    # 保留最近更新的一条，删除其余旧会话，避免创建唯一约束失败。
    op.execute(
        sa.text(
            """
            DELETE FROM user_tokens
            WHERE id IN (
                SELECT id
                FROM (
                    SELECT
                        id,
                        row_number() OVER (
                            PARTITION BY user_id
                            ORDER BY updated_at DESC, created_at DESC, id DESC
                        ) AS row_number
                    FROM user_tokens
                ) ranked_sessions
                WHERE row_number > 1
            )
            """
        )
    )

    op.create_unique_constraint(
        "uq_user_tokens_user_id",
        "user_tokens",
        ["user_id"],
    )
    op.create_unique_constraint(
        "uq_user_tokens_jti",
        "user_tokens",
        ["jti"],
    )


def downgrade() -> None:
    """回滚 user_id / jti 唯一约束。"""
    op.drop_constraint("uq_user_tokens_jti", "user_tokens", type_="unique")
    op.drop_constraint("uq_user_tokens_user_id", "user_tokens", type_="unique")
