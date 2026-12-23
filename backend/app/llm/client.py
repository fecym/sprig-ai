"""统一 LLM 网关入口。"""

import logging
from collections.abc import AsyncIterator

from openai import AsyncOpenAI

from app.core.errors import AppError, ErrorCode
from app.llm.chat_completions import ChatCompletionsAdapter
from app.llm.responses import ResponsesAdapter
from app.llm.types import (
    LLMAdapter,
    LLMProtocol,
    LLMRequest,
    LLMResult,
    LLMRuntimeConfig,
    LLMStreamEvent,
)

logger = logging.getLogger(__name__)


class LLMClient:
    """根据协议选择适配器，不处理具体协议的请求格式。"""

    def __init__(self, config: LLMRuntimeConfig, api_key: str) -> None:
        self.config = config
        self.client = self._create_client(config=config, api_key=api_key)
        self.adapter = self._create_adapter()

    def _create_client(self, *, config: LLMRuntimeConfig, api_key: str) -> AsyncOpenAI:
        return AsyncOpenAI(
            base_url=config.base_url,
            api_key=api_key,
            timeout=config.default_params.timeout_seconds,
            max_retries=1,
        )

    def _create_adapter(self) -> LLMAdapter:
        if self.config.protocol == LLMProtocol.chat_completions:
            return ChatCompletionsAdapter(self.client, self.config)
        if self.config.protocol == LLMProtocol.responses:
            return ResponsesAdapter(self.client, self.config)
        raise AppError(
            code=ErrorCode.OPERATION_NOT_ALLOWED,
            message=f"暂不支持的 LLM 协议: {self.config.protocol.value}",
        )

    async def complete(self, request: LLMRequest) -> LLMResult:
        logger.info(
            "发送 LLM 请求: protocol=%s model=%s",
            self.config.protocol.value,
            self.config.model,
        )
        return await self.adapter.complete(request)

    def stream(self, request: LLMRequest) -> AsyncIterator[LLMStreamEvent]:
        logger.info(
            "发送 LLM 流式请求: protocol=%s model=%s",
            self.config.protocol.value,
            self.config.model,
        )
        return self.adapter.stream(request)
