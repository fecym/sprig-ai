"""OpenAI Chat Completions 协议适配器。"""

import logging
from collections.abc import AsyncIterator
from typing import Any

from openai import AsyncOpenAI

from app.llm.sdk import close_client, read_field
from app.llm.types import (
    LLMCompleted,
    LLMRequest,
    LLMResult,
    LLMRuntimeConfig,
    LLMStreamEvent,
    LLMTextDelta,
    LLMUsage,
)

logger = logging.getLogger(__name__)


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
            {"role": message.role, "content": message.content or ""} for message in request.messages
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
        # OpenAI Chat Completions 流式响应默认不返回 usage。
        # 显式要求 include_usage 后，兼容该协议的厂商会在流末尾发送一个 choices 为空、
        # usage 非空的 chunk，上层才能把 prompt/completion token 写入消息和快照。
        if stream:
            payload["stream_options"] = {"include_usage": True}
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
        except Exception:
            logger.exception("Chat Completions 非流式请求失败")
            raise
        finally:
            await close_client(self.client)

    async def stream(self, request: LLMRequest) -> AsyncIterator[LLMStreamEvent]:
        """调用 Chat Completions 流式接口并将 chunk 转成统一事件。"""
        finish_reason: str | None = None
        try:
            stream = await self.client.chat.completions.create(
                **self._build_request(request, stream=True)
            )

            async for chunk in stream:
                # 返回结果如下：常见字段
                # ChatCompletionChunk(
                #     choices=[
                #         Choice(
                #             delta=ChoiceDelta(
                #                 content=None, tool_calls=None, reasoning_content='.'
                #             ),
                #             finish_reason=None
                #         )
                #     ],
                #     model='kimi-k3.1-pro',
                #     object='chat.completion.chunk',
                #     usage={
                #         "prompt_tokens": 8,
                #         "completion_tokens": 2,
                #     }
                # )
                choices = read_field(chunk, "choices", []) or []
                choice = choices[0] if choices else None
                if choice is not None:
                    delta = read_field(choice, "delta")
                    content = read_field(delta, "content") if delta is not None else None
                    if isinstance(content, str) and content:
                        yield LLMTextDelta(text=content)

                    raw_finish_reason = read_field(choice, "finish_reason")
                    if raw_finish_reason is not None:
                        finish_reason = str(raw_finish_reason)

                usage = read_field(chunk, "usage")
                if usage is not None:
                    yield LLMUsage(
                        input_tokens=int(read_field(usage, "prompt_tokens", 0) or 0),
                        output_tokens=int(read_field(usage, "completion_tokens", 0) or 0),
                    )
        except Exception:
            logger.exception("Chat Completions 流式请求失败")
            raise
        finally:
            await close_client(self.client)

        # completed 事件始终作为最后一个事件发出，方便上层统一落库。
        yield LLMCompleted(finish_reason=finish_reason)
