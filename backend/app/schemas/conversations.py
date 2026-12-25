from uuid import UUID
from datetime import datetime

from pydantic import Field

from app.models.conversations import ConversationStatus
from app.schemas.common import CamelModel


class ConversationOut(CamelModel):
    id: UUID
    user_id: UUID
    title: str
    llm_config_id: UUID
    status: ConversationStatus
    deleted_at: datetime
    last_message_at: datetime
    archived_at: datetime
    created_at: datetime
    updated_at: datetime


class ConversationPageOut(CamelModel):
    total: int
    list: list[ConversationOut]


class ConversationCreate(CamelModel):
    user_id: UUID
    title: str = Field(..., max_length=100)
    llm_config_id: UUID
    status: ConversationStatus = Field(ConversationStatus.active.value)
    deleted_at: datetime | None
    last_message_at: datetime | None
    archived_at: datetime | None


