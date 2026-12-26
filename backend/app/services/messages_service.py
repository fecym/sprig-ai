"""会话历史消息查询服务。"""

from __future__ import annotations

from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError, ErrorCode
from app.models import Message, MessageSnapshot
from app.models.conversations import Conversations, ConversationStatus
from app.schemas.messages import (
    MessageMetadataOut,
    MessageOut,
    MessagePageOut,
    MessageUsageOut,
)


class MessagesService:
    """消息读取服务；消息写入由 ChatService 统一编排。"""

    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def get_history_messages(
        self,
        conversation_id: UUID,
        user_id: UUID,
        limit: int,
        cursor: UUID | None,
    ) -> MessagePageOut:
        """分页查询当前用户会话的历史消息。

        排序和翻页统一使用 Message.seq，而不是 created_at：
        - 同一事务中创建的用户消息和助手占位消息可能拥有非常接近甚至相同的时间；
        - Message.id 是 UUID，不能代表消息时间顺序；
        - Message.seq 是会话内严格递增序号，最适合作为历史分页的权威顺序。

        对外游标仍然是最后一条消息的 id，前端不需要理解 seq；
        服务端拿到 cursor 后先查询对应消息，再使用它的 seq 继续向前取更早的消息。
        """
        conversation = await self.db.scalar(
            select(Conversations.id).where(
                Conversations.id == conversation_id,
                Conversations.user_id == user_id,
                Conversations.status == ConversationStatus.active.value,
                Conversations.deleted_at.is_(None),
            )
        )
        if conversation is None:
            raise AppError(code=ErrorCode.RESOURCE_NOT_FOUND, message="会话不存在")

        # 先按 seq 倒序多取一条，用来判断是否还有更早的历史消息。
        # 这里不使用 created_at，也不使用 Message.id 作为排序兜底。
        # 历史消息接口同时读取快照：SSE 完成事件里带有 finishReason/usage，
        # 如果不从快照补回 metadata，刷新或重新打开会话后前端就不知道回复曾被截断。
        query = (
            select(Message, MessageSnapshot)
            .outerjoin(MessageSnapshot, MessageSnapshot.message_id == Message.id)
            .where(Message.conversation_id == conversation_id)
            .order_by(Message.seq.desc())
            .limit(limit + 1)
        )

        if cursor is not None:
            # 对外 cursor 是 messageId，内部转换成对应消息的 seq。
            cursor_msg = await self.db.get(Message, cursor)
            if cursor_msg is None or cursor_msg.conversation_id != conversation_id:
                raise AppError(code=ErrorCode.INVALID_PARAM, message="无效的分页游标")
            # 当前列表是倒序查询，下一页只能取 seq 小于游标的更早消息。
            query = query.where(Message.seq < cursor_msg.seq)

        rows = list((await self.db.execute(query)).all())
        has_more = len(rows) > limit
        page_rows = rows[:limit]
        # 前端消息列表按时间正序展示，所以把倒序查询结果反转后再返回。
        items = [
            self._to_message_out(message, snapshot) for message, snapshot in reversed(page_rows)
        ]
        # 当前页倒序结果的最后一条是这一页最早的消息，下一页从它之前继续取。
        next_cursor = page_rows[-1][0].id if has_more and page_rows else None
        return MessagePageOut(
            items=items,
            has_more=has_more,
            next_cursor=next_cursor,
        )

    @staticmethod
    def _to_message_out(
        message: Message,
        snapshot: MessageSnapshot | None,
    ) -> MessageOut:
        """把 ORM 消息和对应快照转换成前端消息结构。

        Message 表本身不保存生成元数据；助手消息的 finishReason、token 用量和错误信息
        都来自一对一快照。历史接口补齐 metadata 后，刷新页面仍能展示截断或过滤提示。
        """
        metadata = MessageMetadataOut()
        if snapshot is not None:
            metadata = MessageMetadataOut(
                model=snapshot.model,
                llm_config_name=snapshot.llm_config_name,
                persona_key=snapshot.persona_key,
                usage=MessageUsageOut(
                    prompt_tokens=snapshot.prompt_tokens,
                    completion_tokens=snapshot.completion_tokens,
                    total_tokens=snapshot.total_tokens,
                ),
                finish_reason=snapshot.finish_reason,
                error_code=snapshot.error_code,
                error_message=snapshot.error_message,
            )

        return MessageOut.model_validate(message).model_copy(update={"metadata": metadata})
