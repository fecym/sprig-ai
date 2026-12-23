"""统一 LLM 客户端入口。"""

import logging
from typing import Any

from openai import AsyncOpenAI

from app.core.errors import AppError, ErrorCode
from app.llm.chat_completions import ChatCompletionsProtocol
from app.llm.responses import ResponseProtocol
from app.llm.types import LLMResult
from app.models.llm_configs import LlmConfigs, LLMProtocol

logger = logging.getLogger(__name__)


class LLMClient:
    """根据配置和协议选择具体适配器。"""

    def __init__(self, config: LlmConfigs, api_key: str) -> None:
        self.config = config
        self.api_key = api_key
        self.client = self._create_client(config=config, api_key=api_key)

    @staticmethod
    def _create_client(*, config: LlmConfigs, api_key: str) -> AsyncOpenAI:
        return AsyncOpenAI(
            base_url=config.base_url,
            api_key=api_key,
            timeout=config.default_params["timeout_seconds"],
            max_retries=1,
        )

    @staticmethod
    def _build_request(
        *,
        config: LlmConfigs,
        messages: list[dict[str, Any]],
        stream: bool = False,
    ) -> dict[str, Any]:
        request: dict[str, Any] = {
            "model": config.model,
            "messages": messages,
            "stream": stream,
            "max_tokens": config.default_params["max_tokens"],
        }

        # 部分模型不支持 temperature，未配置时不发送该字段。
        temperature = config.default_params.get("temperature")
        if temperature is not None:
            request["temperature"] = temperature
        return request

    async def complete(
        self,
        *,
        protocol: LLMProtocol,
        messages: list[dict[str, Any]],
    ) -> LLMResult:
        request = self._build_request(config=self.config, messages=messages)
        logger.info(
            "发送 LLM 测试请求: config_id=%s protocol=%s model=%s",
            self.config.id,
            protocol.value,
            self.config.model,
        )
        if protocol == LLMProtocol.chat_completions:
            return await ChatCompletionsProtocol(self.client).complete(request)
        if protocol == LLMProtocol.responses:
            return await ResponseProtocol(self.client).complete(request)
        raise AppError(
            code=ErrorCode.OPERATION_NOT_ALLOWED,
            message=f"暂不支持的 LLM 协议: {protocol.value}",
        )

    async def stream(
        self,
        *,
        protocol: LLMProtocol,
        messages: list[dict[str, Any]],
    ) -> Any:
        request = self._build_request(config=self.config, messages=messages, stream=True)
        if protocol == LLMProtocol.chat_completions:
            return await ChatCompletionsProtocol(self.client).stream(request)
        if protocol == LLMProtocol.responses:
            return await ResponseProtocol(self.client).stream(request)
        raise AppError(
            code=ErrorCode.OPERATION_NOT_ALLOWED,
            message=f"暂不支持的 LLM 协议: {protocol.value}",
        )
