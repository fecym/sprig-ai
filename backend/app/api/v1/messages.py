"""已有会话的消息发送接口。"""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query
from fastapi.responses import StreamingResponse

from app.api.sse import encode_sse_stream
from app.api.v1.deps import ChatServiceDep, CurrentUserDep, MessagesServiceDep
from app.schemas.chat import ChatMessageRequest
from app.schemas.common import ApiResponse, success_response
from app.schemas.messages import MessagePageOut

router = APIRouter(prefix="/conversations", tags=["messages"])


@router.post("/{conversation_id}/messages")
async def send_message_stream(
    conversation_id: UUID,
    payload: ChatMessageRequest,
    current_user: CurrentUserDep,
    service: ChatServiceDep,
) -> StreamingResponse:
    """向已有会话追加一轮消息并返回助手回复的 SSE 流。"""
    context = await service.prepare_existing_chat(current_user.id, conversation_id, payload)
    return StreamingResponse(
        encode_sse_stream(service.stream_reply(context)),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )


@router.get(
    "/{conversation_id}/messages",
    response_model=ApiResponse[MessagePageOut],
)
async def get_messages(
    service: MessagesServiceDep,
    current_user: CurrentUserDep,
    conversation_id: UUID,
    cursor: Annotated[UUID | None, Query(description="上一页最后一条消息的 id")] = None,
    limit: Annotated[int, Query(title="分页限制", ge=1, le=100)] = 20,
) -> ApiResponse[MessagePageOut]:
    """获取当前用户会话的消息列表。"""
    data = await service.get_history_messages(
        conversation_id,
        current_user.id,
        limit,
        cursor,
    )
    return success_response(message="获取会话消息列表成功", data=data)
