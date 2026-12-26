"""LLM 协议适配器单元测试。"""

from types import SimpleNamespace
from typing import Any

import pytest

from app.llm.chat_completions import ChatCompletionsAdapter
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
