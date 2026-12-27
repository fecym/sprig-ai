"""LLM 协议适配器单元测试。"""

from types import SimpleNamespace
from typing import Any

import pytest

from app.llm.chat_completions import ChatCompletionsAdapter
from app.llm.responses import ResponsesAdapter
from app.llm.types import (
    LLMDefaultParams,
    LLMMessage,
    LLMProtocol,
    LLMRequest,
    LLMRuntimeConfig,
)


class FakeCompletions:
    """记录 Adapter 最终传给 OpenAI SDK 的请求参数。"""

    def __init__(self) -> None:
        self.payload: dict[str, Any] = {}

    async def create(self, **kwargs: Any) -> dict[str, Any]:
        self.payload = kwargs
        return {
            "choices": [
                {
                    "message": {"content": "hello"},
                    "finish_reason": "stop",
                }
            ],
            "usage": {
                "prompt_tokens": 12,
                "completion_tokens": 3,
            },
        }


@pytest.mark.asyncio
async def test_chat_completions_adapter_builds_protocol_payload() -> None:
    """Chat Completions 请求格式和响应转换应由 Adapter 自己负责。"""
    completions = FakeCompletions()
    client = SimpleNamespace(chat=SimpleNamespace(completions=completions))
    config = LLMRuntimeConfig(
        protocol=LLMProtocol.chat_completions,
        base_url="https://api.example.com/v1",
        model="test-model",
        default_params=LLMDefaultParams(
            temperature=None,
            max_tokens=512,
            top_p=0.9,
            timeout_seconds=30,
        ),
    )
    adapter = ChatCompletionsAdapter(client, config)  # type: ignore[arg-type]

    result = await adapter.complete(
        LLMRequest(
            system_prompt="你是简洁助手",
            messages=[LLMMessage(role="user", content="你好")],
            max_tokens=1024,
        )
    )

    assert completions.payload["model"] == "test-model"
    assert completions.payload["messages"] == [
        {"role": "system", "content": "你是简洁助手"},
        {"role": "user", "content": "你好"},
    ]
    assert completions.payload["max_tokens"] == 1024
    assert completions.payload["top_p"] == 0.9
    assert completions.payload["stream"] is False
    # stream_options 只属于流式请求，非流式 complete 不应携带。
    assert "stream_options" not in completions.payload
    assert "temperature" not in completions.payload

    assert result.content == "hello"
    assert result.input_tokens == 12
    assert result.output_tokens == 3
    assert result.finish_reason == "stop"


class FakeStreamingCompletions:
    """模拟 OpenAI AsyncStream，验证 chunk 到统一事件的转换。"""

    def __init__(self) -> None:
        self.payload: dict[str, Any] = {}

    async def create(self, **kwargs: Any) -> Any:
        self.payload = kwargs

        async def chunks() -> Any:
            yield {
                "choices": [
                    {
                        "delta": {"content": "你"},
                        "finish_reason": None,
                    }
                ],
                "usage": None,
            }
            yield {
                "choices": [
                    {
                        "delta": {"content": "好"},
                        "finish_reason": "stop",
                    }
                ],
                "usage": None,
            }
            yield {
                "choices": [],
                "usage": {
                    "prompt_tokens": 8,
                    "completion_tokens": 2,
                },
            }

        return chunks()


@pytest.mark.asyncio
async def test_chat_completions_adapter_stream_yields_normalized_events() -> None:
    """流式调用必须用 async for 消费，并输出文本、用量和完成事件。"""
    from app.llm.types import LLMCompleted, LLMTextDelta, LLMUsage

    completions = FakeStreamingCompletions()
    client = SimpleNamespace(chat=SimpleNamespace(completions=completions))
    config = LLMRuntimeConfig(
        protocol=LLMProtocol.chat_completions,
        base_url="https://api.example.com/v1",
        model="test-model",
        default_params=LLMDefaultParams(),
    )
    adapter = ChatCompletionsAdapter(client, config)  # type: ignore[arg-type]

    events = [
        event
        async for event in adapter.stream(
            LLMRequest(messages=[LLMMessage(role="user", content="你好")])
        )
    ]

    assert completions.payload["stream"] is True
    # 不主动要求 include_usage 时，多数兼容厂商的流式 chunk 不会返回 token 用量。
    assert completions.payload["stream_options"] == {"include_usage": True}
    assert events[0] == LLMTextDelta(text="你")
    assert events[1] == LLMTextDelta(text="好")
    assert events[2] == LLMUsage(input_tokens=8, output_tokens=2)
    assert events[3] == LLMCompleted(finish_reason="stop")


class FakeResponses:
    """模拟 Responses API 非流式响应并记录请求参数。"""

    def __init__(self) -> None:
        self.payload: dict[str, Any] = {}

    async def create(self, **kwargs: Any) -> dict[str, Any]:
        self.payload = kwargs
        return {
            "status": "completed",
            "output": [
                {
                    "type": "message",
                    "role": "assistant",
                    "content": [{"type": "output_text", "text": "hello"}],
                }
            ],
            "usage": {
                "input_tokens": 12,
                "output_tokens": 3,
                "total_tokens": 15,
            },
        }


@pytest.mark.asyncio
async def test_responses_adapter_builds_protocol_payload() -> None:
    """Responses 请求应使用 instructions/input/max_output_tokens 等协议字段。"""
    responses = FakeResponses()
    client = SimpleNamespace(responses=responses)
    config = LLMRuntimeConfig(
        protocol=LLMProtocol.responses,
        base_url="https://api.example.com/v1",
        model="test-model",
        default_params=LLMDefaultParams(
            temperature=None,
            max_tokens=512,
            top_p=0.9,
            timeout_seconds=30,
        ),
    )
    adapter = ResponsesAdapter(client, config)  # type: ignore[arg-type]

    result = await adapter.complete(
        LLMRequest(
            system_prompt="你是简洁助手",
            messages=[
                LLMMessage(role="user", content="你好"),
                LLMMessage(role="assistant", content="你好，有什么可以帮你？"),
            ],
            max_tokens=1024,
        )
    )

    assert responses.payload["model"] == "test-model"
    assert responses.payload["instructions"] == "你是简洁助手"
    assert responses.payload["input"] == [
        {"role": "user", "content": "你好"},
        {"role": "assistant", "content": "你好，有什么可以帮你？"},
    ]
    assert responses.payload["max_output_tokens"] == 1024
    assert responses.payload["top_p"] == 0.9
    assert responses.payload["stream"] is False
    assert responses.payload["store"] is False
    assert "temperature" not in responses.payload

    assert result.content == "hello"
    assert result.input_tokens == 12
    assert result.output_tokens == 3
    assert result.finish_reason == "stop"


class FakeStreamingResponses:
    """模拟 Responses 流式事件，验证文本、usage 和终态转换。"""

    def __init__(self) -> None:
        self.payload: dict[str, Any] = {}

    async def create(self, **kwargs: Any) -> Any:
        self.payload = kwargs

        async def events() -> Any:
            yield {"type": "response.output_text.delta", "delta": "你"}
            yield {"type": "response.output_text.delta", "delta": "好"}
            yield {
                "type": "response.completed",
                "response": {
                    "status": "completed",
                    "output": [
                        {
                            "type": "message",
                            "role": "assistant",
                            "content": [{"type": "output_text", "text": "你好"}],
                        }
                    ],
                    "usage": {"input_tokens": 8, "output_tokens": 2},
                },
            }

        return events()


@pytest.mark.asyncio
async def test_responses_adapter_stream_yields_normalized_events() -> None:
    """Responses 流式事件必须转换为统一文本、usage 和完成事件。"""
    from app.llm.types import LLMCompleted, LLMTextDelta, LLMUsage

    responses = FakeStreamingResponses()
    client = SimpleNamespace(responses=responses)
    config = LLMRuntimeConfig(
        protocol=LLMProtocol.responses,
        base_url="https://api.example.com/v1",
        model="test-model",
        default_params=LLMDefaultParams(),
    )
    adapter = ResponsesAdapter(client, config)  # type: ignore[arg-type]

    events = [
        event
        async for event in adapter.stream(
            LLMRequest(
                system_prompt="你是简洁助手",
                messages=[LLMMessage(role="user", content="你好")],
            )
        )
    ]

    assert responses.payload["stream"] is True
    assert responses.payload["instructions"] == "你是简洁助手"
    assert events == [
        LLMTextDelta(text="你"),
        LLMTextDelta(text="好"),
        LLMUsage(input_tokens=8, output_tokens=2),
        LLMCompleted(finish_reason="stop"),
    ]


class FakeIncompleteResponses:
    """模拟达到输出上限的 Responses 响应。"""

    async def create(self, **kwargs: Any) -> dict[str, Any]:
        return {
            "status": "incomplete",
            "incomplete_details": {"reason": "max_output_tokens"},
            "output": [],
            "usage": {"input_tokens": 8, "output_tokens": 16},
        }


@pytest.mark.asyncio
async def test_responses_adapter_maps_incomplete_output_to_length() -> None:
    """max_output_tokens 中断应映射为统一 finishReason=length。"""
    adapter = ResponsesAdapter(
        SimpleNamespace(responses=FakeIncompleteResponses()),  # type: ignore[arg-type]
        LLMRuntimeConfig(
            protocol=LLMProtocol.responses,
            base_url="https://api.example.com/v1",
            model="test-model",
            default_params=LLMDefaultParams(),
        ),
    )

    result = await adapter.complete(
        LLMRequest(messages=[LLMMessage(role="user", content="请详细回答")])
    )

    assert result.content is None
    assert result.input_tokens == 8
    assert result.output_tokens == 16
    assert result.finish_reason == "length"


class FakeFinalOnlyResponses:
    """模拟只在 response.completed 中返回正文、没有文本 delta 的供应商。"""

    async def create(self, **kwargs: Any) -> Any:
        async def events() -> Any:
            yield {
                "type": "response.completed",
                "response": {
                    "status": "completed",
                    "output": [
                        {
                            "type": "message",
                            "role": "assistant",
                            "content": [{"type": "output_text", "text": "完整正文"}],
                        }
                    ],
                    "usage": {"input_tokens": 4, "output_tokens": 4},
                },
            }

        return events()


@pytest.mark.asyncio
async def test_responses_adapter_stream_falls_back_to_final_output_text() -> None:
    """只在最终响应里返回正文时，也不能把回复变成空内容。"""
    from app.llm.types import LLMCompleted, LLMTextDelta, LLMUsage

    adapter = ResponsesAdapter(
        SimpleNamespace(responses=FakeFinalOnlyResponses()),  # type: ignore[arg-type]
        LLMRuntimeConfig(
            protocol=LLMProtocol.responses,
            base_url="https://api.example.com/v1",
            model="test-model",
            default_params=LLMDefaultParams(),
        ),
    )

    events = [
        event
        async for event in adapter.stream(
            LLMRequest(messages=[LLMMessage(role="user", content="你好")])
        )
    ]

    assert events == [
        LLMTextDelta(text="完整正文"),
        LLMUsage(input_tokens=4, output_tokens=4),
        LLMCompleted(finish_reason="stop"),
    ]


class FakeFailedResponses:
    """模拟上游返回 response.failed 事件的流式响应。"""

    async def create(self, **kwargs: Any) -> Any:
        async def events() -> Any:
            yield {
                "type": "response.failed",
                "response": {
                    "status": "failed",
                    "error": {
                        "code": "server_error",
                        "message": "上游模型服务异常",
                    },
                },
            }

        return events()


@pytest.mark.asyncio
async def test_responses_adapter_raises_on_failed_stream_event() -> None:
    """response.failed 必须抛给 ChatService，按失败消息处理而不是假装正常完成。"""
    adapter = ResponsesAdapter(
        SimpleNamespace(responses=FakeFailedResponses()),  # type: ignore[arg-type]
        LLMRuntimeConfig(
            protocol=LLMProtocol.responses,
            base_url="https://api.example.com/v1",
            model="test-model",
            default_params=LLMDefaultParams(),
        ),
    )

    with pytest.raises(RuntimeError, match="server_error: 上游模型服务异常"):
        _ = [
            event
            async for event in adapter.stream(
                LLMRequest(messages=[LLMMessage(role="user", content="你好")])
            )
        ]


class FakeTruncatedResponses:
    """模拟没有终态事件就提前结束的异常流。"""

    async def create(self, **kwargs: Any) -> Any:
        async def events() -> Any:
            yield {"type": "response.output_text.delta", "delta": "半截"}

        return events()


@pytest.mark.asyncio
async def test_responses_adapter_raises_when_stream_has_no_terminal_event() -> None:
    """Responses 流必须以终态事件收尾，缺少时不能当作正常完成。"""
    adapter = ResponsesAdapter(
        SimpleNamespace(responses=FakeTruncatedResponses()),  # type: ignore[arg-type]
        LLMRuntimeConfig(
            protocol=LLMProtocol.responses,
            base_url="https://api.example.com/v1",
            model="test-model",
            default_params=LLMDefaultParams(),
        ),
    )

    with pytest.raises(RuntimeError, match="未收到完成事件"):
        _ = [
            event
            async for event in adapter.stream(
                LLMRequest(messages=[LLMMessage(role="user", content="你好")])
            )
        ]
