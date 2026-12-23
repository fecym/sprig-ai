"""OpenAI Responses 协议适配器。

当前先保留统一接口，具体请求构造和响应解析后续补充。
"""

from collections.abc import AsyncIterator

from openai import AsyncOpenAI

from app.llm.types import (
    LLMRequest,
    LLMResult,
    LLMRuntimeConfig,
    LLMStreamEvent,
)


class ResponsesAdapter:
    """Responses API 协议适配器。"""

    def __init__(self, client: AsyncOpenAI, config: LLMRuntimeConfig) -> None:
        self.client = client
        self.config = config

    async def complete(self, request: LLMRequest) -> LLMResult:
        raise NotImplementedError("Responses API 非流式调用尚未实现")

    def stream(self, request: LLMRequest) -> AsyncIterator[LLMStreamEvent]:
        raise NotImplementedError("Responses API 流式调用尚未实现")
