"""消息与生成快照模型。

消息表保存用户看到的聊天内容；快照表保存助手消息生成时使用的配置和结果元数据。
具体消息业务暂不在此处实现。
"""

from __future__ import annotations

from datetime import datetime
from enum import StrEnum
from uuid import UUID, uuid4

from sqlalchemy import (
    JSON,
    BigInteger,
    CheckConstraint,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    Uuid,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.db.types import UTCDateTime


class MessageRole(StrEnum):
    """消息角色。"""

    user = "user"
    assistant = "assistant"


class MessageStatus(StrEnum):
    """消息状态。"""

    pending = "pending"
    streaming = "streaming"
    completed = "completed"
    failed = "failed"
    canceled = "canceled"
    interrupted = "interrupted"


class Message(Base):
    """会话中的一条消息。"""

    __tablename__ = "messages"

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    conversation_id: Mapped[UUID] = mapped_column(
        ForeignKey("conversations.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
        comment="所属会话",
    )
    seq: Mapped[int] = mapped_column(
        BigInteger,
        nullable=False,
        comment="会话内严格递增序号",
    )
    role: Mapped[str] = mapped_column(String(20), nullable=False, comment="user | assistant")
    content: Mapped[str] = mapped_column(
        Text,
        nullable=False,
        default="",
        comment="消息正文",
    )
    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        comment="消息状态，具体由业务层按角色设置",
    )
    reply_to_id: Mapped[UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("messages.id", ondelete="SET NULL"),
        nullable=True,
        comment="助手消息对应的用户消息",
    )
    client_message_id: Mapped[str | None] = mapped_column(
        String(64),
        nullable=True,
        comment="客户端幂等 ID，用户消息使用",
    )
    completed_at: Mapped[datetime | None] = mapped_column(
        UTCDateTime,
        nullable=True,
        comment="完成、失败或取消时间",
    )

    __table_args__ = (
        UniqueConstraint("conversation_id", "seq", name="uq_messages_conversation_seq"),
        CheckConstraint(
            "role IN ('user', 'assistant')",
            name="ck_messages_role",
        ),
        CheckConstraint(
            "status IN ('pending', 'streaming', 'completed', 'failed', 'canceled', 'interrupted')",
            name="ck_messages_status",
        ),
        Index(
            "uq_messages_conversation_client_message_id",
            "conversation_id",
            "client_message_id",
            unique=True,
            postgresql_where=text("client_message_id IS NOT NULL"),
            sqlite_where=text("client_message_id IS NOT NULL"),
        ),
        # 同一会话同一时间只允许一个助手消息处于生成中状态。
        Index(
            "uq_messages_active_assistant_generation",
            "conversation_id",
            unique=True,
            postgresql_where=text("role = 'assistant' AND status IN ('pending', 'streaming')"),
            sqlite_where=text("role = 'assistant' AND status IN ('pending', 'streaming')"),
        ),
        Index("ix_messages_conversation_created_at", "conversation_id", "created_at"),
    )


class MessageSnapshot(Base):
    """助手消息生成快照，一条助手消息最多对应一条快照。

    快照不冗余保存 user_id 和 conversation_id，因为消息已经绑定会话，会话又绑定用户。
    查询时通过 message_id -> messages.conversation_id -> conversations.user_id 即可完成归属校验，
    避免在多处重复保存同一份归属关系。
    """

    __tablename__ = "message_snapshots"

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    # message_id 唯一，表示快照与助手消息一对一；这也是快照详情接口唯一的定位参数。
    message_id: Mapped[UUID] = mapped_column(
        ForeignKey("messages.id", ondelete="CASCADE"),
        nullable=False,
        unique=True,
        comment="对应的助手消息",
    )
    # 以下配置字段是生成时快照，不设置外键，避免配置删除后快照失效。
    llm_config_id: Mapped[UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        nullable=True,
        comment="生成时使用的 LLM 配置 ID 快照",
    )
    llm_config_name: Mapped[str | None] = mapped_column(
        String(100),
        nullable=True,
        comment="生成时使用的 LLM 配置名称快照",
    )
    protocol: Mapped[str | None] = mapped_column(
        String(30),
        nullable=True,
        comment="生成时使用的响应协议快照",
    )
    model: Mapped[str | None] = mapped_column(
        String(100),
        nullable=True,
        comment="生成时使用的模型名称快照",
    )
    model_params: Mapped[dict[str, object]] = mapped_column(
        JSON().with_variant(JSONB(), "postgresql"),
        nullable=False,
        default=dict,
        comment="生成时的模型参数快照",
    )
    persona_key: Mapped[str | None] = mapped_column(
        String(64),
        nullable=True,
        comment="生成时使用的性格模板 key 快照",
    )
    persona_prompt: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
        comment="生成时实际使用的人格提示词快照",
    )
    ai_name: Mapped[str | None] = mapped_column(
        String(30),
        nullable=True,
        comment="生成时的 AI 自称快照",
    )
    user_alias: Mapped[str | None] = mapped_column(
        String(30),
        nullable=True,
        comment="生成时的用户称呼快照",
    )
    # 以下用量和终态字段在生成完成、失败、取消或中断时回填。
    prompt_tokens: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
        comment="输入 token 数",
    )
    completion_tokens: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
        comment="输出 token 数",
    )
    total_tokens: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
        comment="总 token 数",
    )
    finish_reason: Mapped[str | None] = mapped_column(
        String(50),
        nullable=True,
        comment="模型结束原因",
    )
    error_code: Mapped[int | None] = mapped_column(
        Integer,
        nullable=True,
        comment="失败时的业务错误码",
    )
    error_message: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
        comment="失败时的可读错误信息，不保存敏感上游原文",
    )
