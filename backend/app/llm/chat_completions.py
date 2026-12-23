"""OpenAI Chat Completions 协议适配器。"""

from collections.abc import AsyncIterator
from typing import Any

from openai import AsyncOpenAI

from app.llm.sdk import read_field, close_client
from app.llm.types import (
    LLMRequest,
    LLMResult,
    LLMRuntimeConfig,
    LLMStreamEvent,
)


class ChatCompletionsAdapter:
    """负责构造 Chat Completions 请求并转换响应。"""

    def __init__(self, client: AsyncOpenAI, config: LLMRuntimeConfig) -> None:
        self.client = client
        self.config = config

    def _build_request(self, request: LLMRequest, stream: bool = False) -> dict[str, Any]:
        messages: list[dict[str, str]] = []
        if request.system_prompt:
            messages.append({"role": "system", "content": request.system_prompt})
        messages.extend(
            {"role": message.role, "content": message.content or ""}
            for message in request.messages
        )

        params = self.config.default_params
        temperature = request.temperature if request.temperature is not None else params.temperature
        max_tokens = request.max_tokens if request.max_tokens is not None else params.max_tokens
        top_p = request.top_p if request.top_p is not None else params.top_p

        payload: dict[str, Any] = {
            "model": self.config.model,
            "messages": messages,
            "stream": stream,
            "max_tokens": max_tokens,
        }
        # 部分模型不支持 temperature，未配置时完全不发送该字段。
        if temperature is not None:
            payload["temperature"] = temperature
        if top_p is not None:
            payload["top_p"] = top_p
        return payload

    async def complete(self, request: LLMRequest) -> LLMResult:
        try:
            response = await self.client.chat.completions.create(**self._build_request(request))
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
        except Exception as e:
            logger.error("Chat Completions 完成响应发生错误: %s", e)
        finally:
            await close_client(self.client)

    async def stream(self, request: LLMRequest) -> AsyncIterator[LLMStreamEvent]:
        """流式协议后续实现，当前先明确抛出未实现错误。"""
        raise NotImplementedError("Chat Completions 流式响应尚未实现")
