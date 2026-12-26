"""消息接口 Schema。"""

from __future__ import annotations

from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import Field

from app.models.messages import MessageRole, MessageStatus
from app.schemas.common import CamelModel


class MessageUsageOut(CamelModel):
    """单条助手消息的 token 用量。"""

    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0


class MessageMetadataOut(CamelModel):
    """消息生成元数据；字段均来自生成快照，不影响消息正文本身。"""

    model: str | None = None
    llm_config_name: str | None = None
    persona_key: str | None = None
    usage: MessageUsageOut | None = None
    finish_reason: str | None = None
    error_code: int | None = None
    error_message: str | None = None


class MessageOut(CamelModel):
    """返回给前端的消息对象，字段与前端 Message 类型保持一致。"""

    id: UUID
    conversation_id: UUID
    seq: int
    role: MessageRole
    content: str
    status: MessageStatus
    reply_to_id: UUID | None
    client_message_id: str | None
    # 前端聊天组件直接读取 metadata，后端必须返回对象而不是省略字段。
    metadata: MessageMetadataOut = Field(default_factory=MessageMetadataOut)
    created_at: datetime
    completed_at: datetime | None


class MessagePageOut(CamelModel):
    """分页消息列表。"""

    next_cursor: UUID | None = None
    items: list[MessageOut]
    has_more: bool


class MessageSnapshotOut(CamelModel):
    """单条消息快照详情。

    快照字段是生成时的历史副本，后续修改 LLM 配置或会话人格不会影响这里的数据。
    响应不包含 api_key、Authorization 或其他敏感上游信息。
    """

    # 快照主键和一对一关联的助手消息 ID，后者也是详情接口的定位参数。
    id: UUID
    message_id: UUID

    # 生成时固化的 LLM 配置副本；llm_config_id 不设外键，配置删除后仍可保留快照。
    llm_config_id: UUID | None
    llm_config_name: str | None
    protocol: str | None
    model: str | None
    model_params: dict[str, Any]

    # 生成时固化的人格与称呼副本，便于解释历史回复为什么呈现当时的风格。
    persona_key: str | None
    persona_prompt: str | None
    ai_name: str | None
    user_alias: str | None

    # 本次模型调用的 token 用量、结束原因和统一错误信息。
    prompt_tokens: int
    completion_tokens: int
    total_tokens: int
    finish_reason: str | None
    error_code: int | None
    error_message: str | None

    # 快照创建时间和最近一次回填时间。
    created_at: datetime
    updated_at: datetime


class MessageSnapshotListItemOut(MessageSnapshotOut):
    """快照列表项。

    message_snapshots 表本身不保存会话信息，列表接口通过关联 messages/conversations
    补充会话归属和消息摘要字段，供前端列表直接展示。
    """

    # 以下字段属于列表展示扩展，不写回快照表，因此不会造成归属信息冗余。
    conversation_id: UUID
    conversation_title: str
    message_preview: str
    message_status: MessageStatus


class MessageSnapshotPageOut(CamelModel):
    """分页消息快照列表。"""

    total: int
    list: list[MessageSnapshotListItemOut]
