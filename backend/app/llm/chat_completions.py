"""OpenAI Chat Completions 协议适配器。"""

from typing import Any

from app.llm.sdk import read_field
from app.llm.types import LLMResult


class ChatCompletionsProtocol:
    """把 OpenAI SDK 的 Chat Completions 响应转换成统一 LLMResult。"""

    def __init__(self, client: Any) -> None:
        self.client = client

    async def complete(self, request: dict[str, Any]) -> LLMResult:
        response = await self.client.chat.completions.create(**request)
        choices = read_field(response, "choices", []) or []
        if not choices:
            return LLMResult(content=None)

        choice = choices[0]
        message = read_field(choice, "message")
        content = read_field(message, "content", "")
        usage = read_field(response, "usage")
        finish_reason = read_field(choice, "finish_reason")

        return LLMResult(
            content=str(content) if content is not None else None,
            input_tokens=int(read_field(usage, "prompt_tokens", 0) or 0),
            output_tokens=int(read_field(usage, "completion_tokens", 0) or 0),
            finish_reason=str(finish_reason) if finish_reason is not None else None,
        )

    async def stream(self, request: dict[str, Any]) -> Any:
        """流式协议后续实现，当前先明确抛出未实现错误。"""
        raise NotImplementedError("Chat Completions 流式响应尚未实现")
