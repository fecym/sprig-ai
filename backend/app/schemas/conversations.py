"""会话接口 Schema。"""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from pydantic import Field

from app.models.conversations import ConversationStatus
from app.schemas.common import CamelModel


class ConversationOut(CamelModel):
    """返回给前端的会话信息。"""

    id: UUID
    user_id: UUID
    title: str | None
    llm_config_id: UUID | None
    # 详情/列表接口后续可以补充这两个展示字段，首条消息 SSE 也会返回基础会话对象。
    llm_config_name: str | None = None
    last_message_preview: str | None = None
    status: ConversationStatus
    deleted_at: datetime | None
    last_message_at: datetime | None
    archived_at: datetime | None
    created_at: datetime
    updated_at: datetime


class ConversationPageOut(CamelModel):
    """会话列表页码分页结果。"""

    total: int
    list: list[ConversationOut]


class ConversationUpdate(CamelModel):
    """更新会话可编辑信息的请求模型。

    只允许修改会话标题和当前引用的 LLM 配置；字段均可选，但至少需要提交一个。
    status、deleted_at、archived_at 属于会话生命周期状态，只能由删除/归档等明确接口
    在服务层内部修改，不能用通用 PATCH 请求直接写入。
    """

    # 省略 title 表示不修改标题；显式传 null 会在服务层被拒绝，避免把已有标题清空。
    title: str | None = Field(default=None, min_length=1, max_length=100)
    # 省略表示不修改模型；显式传 null 表示清空当前会话模型，之后发送消息会被阻止。
    llm_config_id: UUID | None = None


class ConversationUpdateAISettings(CamelModel):
    """更新会话 AI 设置。"""

    persona_key: str | None = None
    persona_prompt: str | None = None
    ai_name: str | None = None
    user_alias: str | None = None


class AiSettingsOut(CamelModel):
    """会话 AI 设置。"""

    id: UUID
    conversation_id: UUID
    persona_key: str
    persona_prompt: str
    ai_name: str
    user_alias: str
    created_at: datetime
    updated_at: datetime
