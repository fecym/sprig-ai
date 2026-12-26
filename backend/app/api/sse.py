"""SSE 编码工具。

业务 Service 只产出领域事件，本模块只负责把事件编码成浏览器可消费的 text/event-stream。
"""

from __future__ import annotations

import json
from collections.abc import AsyncIterator

from app.services.chat_service import ChatStreamEvent


def encode_sse_event(event: ChatStreamEvent) -> str:
    """把单个领域事件编码成一帧 SSE 文本。"""
    payload = json.dumps(event.data, ensure_ascii=False, separators=(",", ":"))
    return f"event: {event.event}\ndata: {payload}\n\n"


async def encode_sse_stream(
    events: AsyncIterator[ChatStreamEvent],
) -> AsyncIterator[str]:
    """把领域事件异步生成器转换为 StreamingResponse 需要的文本流。"""
    async for event in events:
        yield encode_sse_event(event)
