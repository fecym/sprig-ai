"""消息快照只读查询服务。

快照本身只保存生成时的模型、人格和用量信息，不冗余保存 user_id 和 conversation_id。
需要用户归属校验时，统一通过以下关系反查：

    message_snapshots.message_id -> messages.id
    messages.conversation_id -> conversations.id
    conversations.user_id -> users.id

这样快照表保持单一职责，同时所有用户端接口仍然可以完成越权校验。
"""

from __future__ import annotations

from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError, ErrorCode
from app.models import Conversations, Message, MessageSnapshot
from app.models.conversations import ConversationStatus
from app.schemas.messages import (
    MessageSnapshotListItemOut,
    MessageSnapshotOut,
    MessageSnapshotPageOut,
)

# 列表页只展示简短摘要，避免把很长的助手回复整段塞进列表响应。
_MESSAGE_PREVIEW_MAX_LENGTH = 140


class SnapshotService:
    """消息快照只读查询服务。

    快照的创建、完成、失败和取消更新属于聊天生成事务，由 ChatService 维护；
    本服务只负责用户端需要的列表和详情查询。
    """

    def __init__(self, db: AsyncSession) -> None:
        # 所有查询共享请求级 AsyncSession，不自行开启事务，由 FastAPI 依赖统一管理。
        self.db = db

    async def get_snapshot_detail(
        self,
        message_id: UUID,
        user_id: UUID,
    ) -> MessageSnapshotOut:
        """按助手消息 ID 查询当前用户的快照详情。

        详情定位只需要 message_id，不需要 conversation_id。由于快照表没有 user_id，
        这里仍然 JOIN messages 和 conversations，目的不是定位快照，而是校验归属：
        1. messages 提供消息所属会话，并确保快照对应的是助手消息；
        2. conversations 提供会话所属用户，并过滤已软删除会话。
        """
        snapshot = await self.db.scalar(
            select(MessageSnapshot)
            # 第一步：通过 message_id 反查消息，得到所属 conversation_id 并限制助手消息。
            .join(Message, Message.id == MessageSnapshot.message_id)
            # 第二步：通过 conversation_id 找到会话，才能判断该快照是否属于当前用户。
            .join(Conversations, Conversations.id == Message.conversation_id)
            .where(
                # 快照一对一绑定 message_id，这是定位快照的唯一业务键。
                MessageSnapshot.message_id == message_id,
                # 快照只允许指向助手消息，用户消息不应存在可对外展示的生成快照。
                Message.role == "assistant",
                # user_id 来自 JWT 解析出的当前用户，不能使用前端传入的用户标识。
                Conversations.user_id == user_id,
                # 软删除或非正常状态的会话不对外暴露其历史快照。
                Conversations.status == ConversationStatus.active.value,
                Conversations.deleted_at.is_(None),
            )
        )
        if snapshot is None:
            # 不区分“快照不存在”和“无权访问”，避免通过错误信息探测其他用户的 message_id。
            raise AppError(code=ErrorCode.RESOURCE_NOT_FOUND, message="消息快照不存在")

        # ORM 实体在响应前转换成公开 Schema，由 CamelModel 统一输出 camelCase。
        return MessageSnapshotOut.model_validate(snapshot)

    async def get_message_snapshots(
        self,
        page: int,
        size: int,
        user_id: UUID,
    ) -> MessageSnapshotPageOut:
        """按 page/size 查询当前用户的快照列表，返回 { total, list }。

        列表比详情多查 messages 和 conversations 两个对象，因为页面还需要：
        - 当前会话标题，用于识别快照属于哪个对话；
        - 助手消息正文摘要和状态，用于识别具体是哪条回复。
        """
        # 一次查询同时取出快照、助手消息和会话，避免列表逐条查询造成 N+1 问题。
        base = (
            select(MessageSnapshot, Message, Conversations)
            # 通过 message_id 找到对应助手消息，并携带 message.content/status 供列表展示。
            .join(Message, Message.id == MessageSnapshot.message_id)
            # 通过消息的 conversation_id 找到会话，并携带会话标题和 userId 做归属过滤。
            .join(Conversations, Conversations.id == Message.conversation_id)
            .where(
                # 只能查询当前登录用户自己的会话。
                Conversations.user_id == user_id,
                # 已软删除或非正常状态的会话不进入快照列表。
                Conversations.status == ConversationStatus.active.value,
                Conversations.deleted_at.is_(None),
            )
        )

        # total 必须按过滤后的完整结果统计，不能使用当前页 limit 后的数量。
        total = await self.db.scalar(select(func.count()).select_from(base.subquery()))
        # created_at 相同的极端情况下再用 id 倒序兜底，保证分页顺序稳定。
        result = await self.db.execute(
            base.order_by(MessageSnapshot.created_at.desc(), MessageSnapshot.id.desc())
            .offset((page - 1) * size)
            .limit(size)
        )

        items: list[MessageSnapshotListItemOut] = []
        for snapshot, message, conversation in result.all():
            # 先把 ORM 快照转换为安全响应字段，再补充列表页专用展示信息。
            snapshot_out = MessageSnapshotOut.model_validate(snapshot)

            # 合并连续空白并截断摘要；生成中的消息没有正文时给出明确占位文案。
            normalized_content = " ".join(message.content.split())
            preview = (
                normalized_content[:_MESSAGE_PREVIEW_MAX_LENGTH]
                if normalized_content
                else (
                    "正在生成回复…"
                    if message.status in ("pending", "streaming")
                    else "暂无正文内容"
                )
            )

            # model_dump() 得到快照公开字段，再拼入会话和消息的只读展示字段。
            item = MessageSnapshotListItemOut.model_validate(
                {
                    **snapshot_out.model_dump(),
                    "conversation_id": conversation.id,
                    "conversation_title": conversation.title or "未命名会话",
                    "message_preview": preview,
                    "message_status": message.status,
                }
            )
            items.append(item)

        return MessageSnapshotPageOut(total=int(total or 0), list=items)
