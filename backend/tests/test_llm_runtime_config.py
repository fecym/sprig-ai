"""ORM 配置到 LLM 运行配置的转换测试。"""

from typing import Any
from uuid import uuid4

import pytest

import app.services.llm_runtime_config as runtime_module
from app.core.errors import AppError, ErrorCode
from app.llm.types import LLMProtocol
from app.models.llm_configs import LlmConfigs
from app.services.llm_runtime_config import build_llm_runtime_config, create_llm_client


def make_config(
    *,
    protocol: str = "chat_completions",
    default_params: dict[str, Any] | None = None,
    api_key_ciphertext: str | None = None,
) -> LlmConfigs:
    """构造不依赖数据库的临时 ORM 对象。"""
    return LlmConfigs(
        id=uuid4(),
        user_id=uuid4(),
        name="test-config",
        protocol=protocol,
        base_url="https://api.example.com/v1",
        api_key_ciphertext=api_key_ciphertext,
        api_key_last4=None,
        model="test-model",
        default_params=default_params
        or {
            "temperature": 0.5,
            "max_tokens": 1024,
            "timeout_seconds": 30,
        },
        max_context_tokens=32000,
        is_default=False,
        enabled=True,
    )


def test_build_llm_runtime_config_converts_non_secret_fields() -> None:
    """Builder 只转换可安全传递的运行时配置。"""
    config = make_config()
    runtime = build_llm_runtime_config(config)

    assert runtime.protocol == LLMProtocol.chat_completions
    assert runtime.base_url == "https://api.example.com/v1"
    assert runtime.model == "test-model"
    assert runtime.default_params.temperature == 0.5
    assert runtime.default_params.max_tokens == 1024
    assert runtime.default_params.timeout_seconds == 30
    assert runtime.max_context_tokens == 32000
    assert not hasattr(runtime, "api_key")


def test_build_llm_runtime_config_uses_reasoning_safe_default_max_tokens() -> None:
    """旧配置缺少 max_tokens 时，应补成能容纳推理过程的 8192 默认上限。"""
    config = make_config(default_params={"temperature": 0.7})
    runtime = build_llm_runtime_config(config)

    assert runtime.default_params.max_tokens == 8192


def test_build_llm_runtime_config_rejects_invalid_protocol() -> None:
    with pytest.raises(AppError) as exc_info:
        build_llm_runtime_config(make_config(protocol="unknown"))

    assert exc_info.value.code == ErrorCode.LLM_CONFIG_INVALID


def test_create_llm_client_decrypts_key_only_at_call_boundary(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """API Key 在创建调用客户端时解密，不进入 LLMRuntimeConfig。"""
    captured: dict[str, Any] = {}

    class FakeClient:
        def __init__(self, runtime_config: Any, api_key: str) -> None:
            captured["runtime"] = runtime_config
            captured["api_key"] = api_key

    monkeypatch.setattr(runtime_module, "decrypt_api_key", lambda _: "sk-secret")
    monkeypatch.setattr(runtime_module, "LLMClient", FakeClient)

    create_llm_client(make_config(api_key_ciphertext="encrypted-value"))

    assert captured["api_key"] == "sk-secret"
    assert not hasattr(captured["runtime"], "api_key")


def test_create_llm_client_maps_decrypt_failure_to_config_error(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def fail_decrypt(_: str) -> str:
        raise ValueError("invalid token")

    monkeypatch.setattr(runtime_module, "decrypt_api_key", fail_decrypt)

    with pytest.raises(AppError) as exc_info:
        create_llm_client(make_config(api_key_ciphertext="invalid"))

    assert exc_info.value.code == ErrorCode.LLM_CONFIG_INVALID
    assert "API Key 解密失败" in exc_info.value.message
