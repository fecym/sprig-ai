"""OpenAI Responses 协议适配器。

这一层只负责把项目内的统一 LLM 请求转换成 Responses API 参数，
并把 Response / ResponseStreamEvent 映射回 LLMResult 和 LLMStreamEvent，
不把 OpenAI SDK 的专用对象泄漏到业务层。
"""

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


class ResponsesAdapter:
    """OpenAI Responses API 协议适配器。"""

    def __init__(self, client: AsyncOpenAI, config: LLMRuntimeConfig) -> None:
        self.client = client
        self.config = config

    def _build_request(self, request: LLMRequest, *, stream: bool = False) -> dict[str, Any]:
        """把统一请求转换成 Responses API 的 create 参数。

        与 Chat Completions 的差异：
        - 系统提示词放在 `instructions`；
        - 多轮消息放在 `input`；
        - 生成长度上限字段叫 `max_output_tokens`，不是 `max_tokens`。
        """
        params = self.config.default_params
        max_output_tokens = (
            request.max_tokens if request.max_tokens is not None else params.max_tokens
        )
        temperature = request.temperature if request.temperature is not None else params.temperature
        top_p = request.top_p if request.top_p is not None else params.top_p

        payload: dict[str, Any] = {
            "model": self.config.model,
            "input": [
                {"role": message.role, "content": message.content or ""}
                for message in request.messages
            ],
            "max_output_tokens": max_output_tokens,
            # 会话历史由本项目维护，不依赖服务端保存 response，
            # 避免隐式持久化用户内容。
            "store": False,
            "stream": stream,
        }
        if request.system_prompt:
            payload["instructions"] = request.system_prompt
        # 与 Chat Completions 保持一致：未配置时不发送，兼容不支持这些参数的推理模型。
        if temperature is not None:
            payload["temperature"] = temperature
        if top_p is not None:
            payload["top_p"] = top_p
        return payload

    @staticmethod
    def _extract_output_text(response: Any) -> str:
        """从最终 Response 中提取助手可见文本。

        Responses 的 output 是复合结构，可能同时包含 reasoning、tool call 和 message。
        这里只取 message 中的 output_text 与 refusal，保持与聊天消息正文对应的语义。
        """
        parts: list[str] = []
        output_items = read_field(response, "output", []) or []
        for item in output_items:
            if read_field(item, "type") != "message":
                continue
            content_items = read_field(item, "content", []) or []
            for content in content_items:
                content_type = read_field(content, "type")
                if content_type in ("output_text", "text"):
                    text = read_field(content, "text")
                    if isinstance(text, str) and text:
                        parts.append(text)
                elif content_type == "refusal":
                    refusal = read_field(content, "refusal")
                    if isinstance(refusal, str) and refusal:
                        parts.append(refusal)

        if parts:
            return "".join(parts)
        # 兼容 SDK 的 output_text 便利属性或测试中的简化响应。
        output_text = read_field(response, "output_text")
        return output_text if isinstance(output_text, str) else ""

    @staticmethod
    def _extract_usage(response: Any) -> tuple[int, int] | None:
        """从 Response.usage 读取输入、输出 token；没有 usage 时返回 None。"""
        usage = read_field(response, "usage")
        if usage is None:
            return None
        input_tokens = int(read_field(usage, "input_tokens", 0) or 0)
        output_tokens = int(read_field(usage, "output_tokens", 0) or 0)
        return input_tokens, output_tokens

    @staticmethod
    def _response_error_message(response: Any, fallback: str) -> str:
        """提取 response.error 中的可读信息，供上层统一记录上游失败。"""
        error = read_field(response, "error")
        if error is None:
            return fallback
        code = read_field(error, "code")
        message = read_field(error, "message")
        if message:
            return f"{code}: {message}" if code else str(message)
        return fallback

    def _finish_reason_from_response(self, response: Any) -> str | None:
        """把 Responses 的 status/incomplete_details 映射成统一 finishReason。"""
        status = read_field(response, "status")
        if status in (None, "completed"):
            return "stop"
        if status == "cancelled":
            return "canceled"
        if status == "failed":
            raise RuntimeError(self._response_error_message(response, "Responses API 请求失败"))
        if status == "incomplete":
            details = read_field(response, "incomplete_details")
            reason = read_field(details, "reason") if details is not None else None
            if reason == "max_output_tokens":
                return "length"
            if reason == "content_filter":
                return "content_filter"
            return str(reason) if reason else "length"
        return str(status)

    async def complete(self, request: LLMRequest) -> LLMResult:
        """执行非流式 Responses 调用并转换为统一结果。"""
        try:
            response = await self.client.responses.create(
                **self._build_request(request, stream=False)
            )
            status = read_field(response, "status")
            if status == "failed":
                raise RuntimeError(self._response_error_message(response, "Responses API 请求失败"))

            usage = self._extract_usage(response)
            input_tokens, output_tokens = usage if usage is not None else (0, 0)
            return LLMResult(
                content=self._extract_output_text(response) or None,
                input_tokens=input_tokens,
                output_tokens=output_tokens,
                finish_reason=self._finish_reason_from_response(response),
            )
        except Exception:
            logger.exception("Responses API 非流式请求失败")
            raise
        finally:
            await close_client(self.client)

    async def stream(self, request: LLMRequest) -> AsyncIterator[LLMStreamEvent]:
        """执行流式 Responses 调用并输出统一的文本、用量和完成事件。"""
        emitted_parts: list[str] = []
        try:
            stream = await self.client.responses.create(**self._build_request(request, stream=True))

            async for event in stream:
                event_type = read_field(event, "type")

                if event_type == "response.output_text.delta":
                    delta = read_field(event, "delta")
                    if isinstance(delta, str) and delta:
                        emitted_parts.append(delta)
                        yield LLMTextDelta(text=delta)
                    continue

                # refusal 也是用户需要看到的最终正文内容，
                # 不能因为没有 output_text.delta 就变成空回复。
                if event_type == "response.refusal.delta":
                    delta = read_field(event, "delta")
                    if isinstance(delta, str) and delta:
                        emitted_parts.append(delta)
                        yield LLMTextDelta(text=delta)
                    continue

                if event_type == "error":
                    message = read_field(event, "message", "Responses API 流式请求失败")
                    code = read_field(event, "code")
                    raise RuntimeError(f"{code}: {message}" if code else str(message))

                if event_type == "response.failed":
                    response = read_field(event, "response")
                    raise RuntimeError(
                        self._response_error_message(response, "Responses API 流式请求失败")
                    )

                if event_type in ("response.completed", "response.incomplete"):
                    response = read_field(event, "response")
                    final_text = self._extract_output_text(response)
                    emitted_text = "".join(emitted_parts)
                    # 某些兼容供应商只在最终 response 中给完整正文而不产生 delta，这里补发一次，
                    # 但不会重复已经流式发送过的内容。
                    if final_text and final_text != emitted_text:
                        if not emitted_text:
                            yield LLMTextDelta(text=final_text)
                        elif final_text.startswith(emitted_text):
                            yield LLMTextDelta(text=final_text[len(emitted_text) :])

                    usage = self._extract_usage(response)
                    if usage is not None:
                        input_tokens, output_tokens = usage
                        yield LLMUsage(
                            input_tokens=input_tokens,
                            output_tokens=output_tokens,
                        )
                    yield LLMCompleted(finish_reason=self._finish_reason_from_response(response))
                    return

            # Responses 协议以 response.completed / response.incomplete / response.failed 收尾。
            # 如果流在网络层正常关闭却没有终态事件，按上游异常处理，避免把半截回复当成完成。
            raise RuntimeError("Responses API 流在未收到完成事件的情况下结束")
        except Exception:
            logger.exception("Responses API 流式请求失败")
            raise
        finally:
            await close_client(self.client)
