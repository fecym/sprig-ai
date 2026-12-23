"""OpenAI Responses 协议适配器。

当前先保留统一接口，具体响应解析后续补充。
"""

from typing import Any

from app.llm.types import LLMResult


class ResponseProtocol:
    """Responses API 协议适配器。"""

    def __init__(self, client: Any) -> None:
        self.client = client

    async def complete(self, request: dict[str, Any]) -> LLMResult:
        raise NotImplementedError("Responses API 非流式调用尚未实现")

    async def stream(self, request: dict[str, Any]) -> Any:
        raise NotImplementedError("Responses API 流式调用尚未实现")
