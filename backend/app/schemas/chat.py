"""聊天流式接口请求 Schema。"""

from __future__ import annotations

from uuid import UUID

from pydantic import Field

from app.schemas.common import CamelModel


class ChatMessageRequest(CamelModel):
    """已有会话发送消息的请求体。"""

    content: str = Field(min_length=1, max_length=20_000)
    client_message_id: str = Field(min_length=1, max_length=64)


class ChatStreamRequest(ChatMessageRequest):
    """草稿态发送首条消息的请求体。

    llm_config_id 可以为空；为空时由服务层解析当前用户默认启用的模型配置。
    """

    llm_config_id: UUID | None = None
