"""会话级人格配置模型。

一个会话对应一条配置。persona_prompt 是模板内容的会话副本，用户可修改且不影响模板。
"""

from __future__ import annotations

from uuid import UUID, uuid4

from sqlalchemy import ForeignKey, String, Text, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class ConversationAISettings(Base):
    """会话的人格、自称和用户称呼配置。"""

    __tablename__ = "conversation_ai_settings"

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    conversation_id: Mapped[UUID] = mapped_column(
        ForeignKey("conversations.id", ondelete="CASCADE"),
        nullable=False,
        unique=True,
        comment="所属会话，一个会话只有一条配置",
    )
    persona_key: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("persona_templates.key", ondelete="RESTRICT"),
        nullable=False,
        comment="来源性格模板 key",
    )
    persona_prompt: Mapped[str] = mapped_column(
        Text,
        nullable=False,
        comment="当前会话实际使用的人格内容，可从模板复制后单独修改",
    )
    ai_name: Mapped[str] = mapped_column(
        String(30),
        nullable=False,
        default="小语",
        server_default="小语",
        comment="AI 自称",
    )
    user_alias: Mapped[str] = mapped_column(
        String(30),
        nullable=False,
        default="你",
        server_default="你",
        comment="AI 对用户的称呼",
    )
