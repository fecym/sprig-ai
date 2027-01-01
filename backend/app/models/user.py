from datetime import datetime
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import ForeignKey, String, UniqueConstraint, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.db.types import UTCDateTime

# | 字段            | 类型        | 约束与说明                |
# |-----------------|-------------|---------------------------|
# | `id`            | UUID        | 主键                      |
# | `username`      | varchar(50) | 可空，规范化后唯一        |
# | `phone`         | varchar(20) | 可空，转换为 E.164 后唯一 |
# | `password_hash` | varchar     | Argon2id 哈希             |
# | `display_name`  | varchar(50) | 展示名称                  |
# | `avatar_url`    | varchar     | 可空                      |
# | `status`        | varchar     | `active / disabled`       |
# | `created_at`    | timestamptz | 创建时间                  |
# | `updated_at`    | timestamptz | 更新时间                  |


class User(Base):
    __tablename__ = "users"
    # UUID 由应用侧生成，提交 flush 时自动填入，不依赖 PostgreSQL 扩展。
    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    # 用户名和手机号至少有一个，因此两边都必须允许 NULL；数据库唯一约束允许多个 NULL。
    username: Mapped[str | None] = mapped_column(String(50), unique=True, nullable=True)
    phone: Mapped[str | None] = mapped_column(String(20), unique=True, nullable=True)
    password_hash: Mapped[str] = mapped_column(String, nullable=False)
    display_name: Mapped[str | None] = mapped_column(String(50), nullable=True)
    avatar_url: Mapped[str | None] = mapped_column(String, nullable=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="active")

    def __init__(
        self,
        *,
        username: str | None = None,
        phone: str | None = None,
        password_hash: str,
        display_name: str | None = None,
        status: str = "active",
        avatar_url: str | None = None,
        **kw: Any,
    ) -> None:
        super().__init__(**kw)
        self.username = username
        self.phone = phone
        self.password_hash = password_hash
        self.display_name = display_name
        self.status = status
        self.avatar_url = avatar_url


class UserToken(Base):
    __tablename__ = "user_tokens"
    __table_args__ = (
        # 单账号单会话：一个用户只允许一条当前 token。
        UniqueConstraint("user_id", name="uq_user_tokens_user_id"),
        # jti 是 JWT 唯一标识，不允许重复。
        UniqueConstraint("jti", name="uq_user_tokens_jti"),
    )
    # UUID 由应用侧生成，提交 flush 时自动填入，不依赖 PostgreSQL 扩展。
    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), nullable=False)
    jti: Mapped[str] = mapped_column(String, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False)

    def __init__(self, *, user_id: UUID, jti: str, expires_at: datetime, **kw: Any) -> None:
        super().__init__(**kw)
        self.user_id = user_id
        self.jti = jti
        self.expires_at = expires_at
