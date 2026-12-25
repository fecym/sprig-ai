import logging

from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.conversations import Conversations
from app.schemas.conversations import ConversationOut, ConversationPageOut

logger = logging.getLogger(__name__)


class ConversationsService:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def get_count(self, user_id: UUID, *, status: str = 'active') -> int:
        res = await self.db.execute(
            select(func.count()).select_from(Conversations).where(Conversations.user_id == user_id).where(
                Conversations.status == status))
        return int(res.scalar_one() or 0)

    async def list_conversations(self, page: int, size: int, user_id: UUID) -> ConversationPageOut:
        count = await self.get_count(user_id)
        offset = (page - 1) * size
        stmt = select(Conversations).where(Conversations.user_id == user_id, Conversations.status == 'active').order_by(
            Conversations.created_at.desc()).limit(size).offset(offset)
        result = await self.db.execute(stmt)
        return ConversationPageOut(total=count, list=result.scalars().all())
