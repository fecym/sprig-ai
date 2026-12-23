"""LLM ORM 配置到调用客户端的共享构建逻辑。

这里负责把数据库中的配置转换成 LLM 层运行配置，并在真正发起调用前解密 API Key。
运行时配置对象本身不保存明文密钥，避免被日志、缓存或消息快照误带出去。
"""

from pydantic import ValidationError

from app.core.crypto import decrypt_api_key
from app.core.errors import AppError, ErrorCode
from app.llm.client import LLMClient
from app.llm.types import LLMDefaultParams, LLMProtocol, LLMRuntimeConfig
from app.models import LlmConfigs
from app.schemas.llm_configs import DefaultParams


def build_llm_runtime_config(config: LlmConfigs) -> LLMRuntimeConfig:
    """把 ORM 配置转换成不含 API Key 的 LLM 运行时配置。"""
    try:
        # 根据数据库里的协议值，找到对应的枚举成员，同时校验这个协议是否合法。
        protocol = LLMProtocol(config.protocol)
    except ValueError as exc:
        raise AppError(
            code=ErrorCode.LLM_CONFIG_INVALID,
            message="不支持的 LLM 协议，请重新保存模型配置",
        ) from exc

    try:
        # 复用 API Schema 校验 JSONB 参数，并统一补齐默认值。
        params = DefaultParams.model_validate(config.default_params or {})
    except ValidationError as exc:
        raise AppError(
            code=ErrorCode.LLM_CONFIG_INVALID,
            message="LLM 配置参数无效，请重新保存模型配置",
        ) from exc

    return LLMRuntimeConfig(
        protocol=protocol,
        base_url=config.base_url,
        model=config.model,
        default_params=LLMDefaultParams(
            temperature=params.temperature,
            max_tokens=params.max_tokens,
            top_p=params.top_p,
            timeout_seconds=params.timeout_seconds,
        ),
        max_context_tokens=config.max_context_tokens,
    )


def create_llm_client(config: LlmConfigs) -> LLMClient:
    """创建一次调用使用的 LLMClient，并在调用前按需解密 API Key。"""
    runtime_config = build_llm_runtime_config(config)

    api_key: str | None = None
    if config.api_key_ciphertext:
        try:
            api_key = decrypt_api_key(config.api_key_ciphertext)
        except (RuntimeError, ValueError) as exc:
            raise AppError(
                code=ErrorCode.LLM_CONFIG_INVALID,
                message="API Key 解密失败，请重新保存模型配置",
            ) from exc

    # 本地模型可能不需要真实 API Key，OpenAI SDK 仍要求一个非空占位值。
    return LLMClient(runtime_config, api_key or "not-required")
