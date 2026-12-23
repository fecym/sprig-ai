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
    assert "temperature" not in completions.payload

    assert result.content == "hello"
    assert result.input_tokens == 12
    assert result.output_tokens == 3
    assert result.finish_reason == "stop"
