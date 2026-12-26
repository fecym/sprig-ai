"""聊天流式接口。

新会话的首条消息通过 POST /api/v1/chat/stream 进入：
先完成短事务落库，再在一个 HTTP 流中持续推送模型输出。
"""

from __future__ import annotations

from fastapi import APIRouter
from fastapi.responses import StreamingResponse

from app.api.sse import encode_sse_stream
from app.api.v1.deps import ChatServiceDep, CurrentUserDep
from app.schemas.chat import ChatStreamRequest

router = APIRouter(prefix="/chat", tags=["chat"])


@router.post("/stream")
async def stream_new_chat(
    payload: ChatStreamRequest,
    current_user: CurrentUserDep,
    service: ChatServiceDep,
) -> StreamingResponse:
    """创建新会话、保存首轮消息并返回助手回复的 SSE 流。

    prepare_new_chat 在返回 StreamingResponse 之前执行，参数、配置或事务错误仍会走
    全局异常处理并返回标准 JSON；只有流已经建立后的模型错误才通过 message.failed 返回。
    """
    context = await service.prepare_new_chat(current_user.id, payload)
    return StreamingResponse(
        encode_sse_stream(service.stream_reply(context)),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )
