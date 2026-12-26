"""会话模型。"""

from __future__ import annotations

from datetime import datetime
from enum import StrEnum
from uuid import UUID, uuid4

from sqlalchemy import ForeignKey, Index, String, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.db.types import UTCDateTime


class ConversationStatus(StrEnum):
    active = "active"
    archived = "archived"
    deleted = "deleted"


class Conversations(Base):
    """用户的一次聊天会话。"""

    __tablename__ = "conversations"

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
        comment="所属用户",
    )
    title: Mapped[str | None] = mapped_column(
        String(100),
        nullable=True,
        comment="会话标题",
    )
    llm_config_id: Mapped[UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("llm_configs.id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
        comment="当前使用的 LLM 配置；为空时禁止发送消息",
    )

    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        comment="会话状态: active/archived/deleted",
        default=ConversationStatus.active.value,
    )

    deleted_at: Mapped[datetime | None] = mapped_column(
        UTCDateTime,
        nullable=True,
        comment="软删除时间",
    )

    last_message_at: Mapped[datetime | None] = mapped_column(
        UTCDateTime,
        nullable=True,
        comment="最近一条消息时间；新会话为空",
    )
    archived_at: Mapped[datetime | None] = mapped_column(
        UTCDateTime,
        nullable=True,
        comment="归档时间，后续功能预留",
    )

    __table_args__ = (Index("ix_conversations_user_last_message", "user_id", "last_message_at"),)
