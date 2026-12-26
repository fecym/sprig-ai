from datetime import datetime
from uuid import UUID

from pydantic import Field, SecretStr

from app.llm.types import LLMProtocol
from app.models.llm_configs import TestStatus
from app.schemas.common import CamelModel


class DefaultParams(CamelModel):
    temperature: float = Field(0.7, ge=0, le=2)
    # 推理模型的 reasoning token 也计入该上限；8192 能避免简单请求被思考过程占满。
    max_tokens: int = Field(8192, ge=1)
    top_p: float | None = Field(default=None, ge=0, le=1)
    timeout_seconds: int = Field(60, ge=1)


class LLMConfigOut(CamelModel):
    """返回给前端的 LLM 配置；不暴露 API Key 密文。"""

    id: UUID
    name: str
    protocol: LLMProtocol
    base_url: str
    has_api_key: bool
    api_key_last4: str | None
    model: str
    default_params: DefaultParams
    max_context_tokens: int | None
    is_default: bool
    enabled: bool
    last_test_at: datetime | None
    last_test_status: TestStatus | None
    created_at: datetime
    updated_at: datetime


class LLMConfigTestResult(CamelModel):
    """LLM 配置连接测试结果。"""

    success: bool
    message: str
    latency_ms: int


class CreateLLMConfigRequest(CamelModel):
    name: str
    protocol: LLMProtocol
    # user_id: UUID
    base_url: str
    # has_api_key: bool
    # CamelModel 会自动生成 JSON alias apiKey，不需要单独手写 alias。
    api_key: SecretStr | None = Field(default=None)
    # api_key_last4: str
    model: str
    default_params: DefaultParams
    max_context_tokens: int
    is_default: bool = Field(False)
    enabled: bool = Field(True)


class UpdateLLMConfigRequest(CamelModel):
    name: str | None = None
    protocol: LLMProtocol | None = None
    base_url: str | None = None
    api_key: SecretStr | None = None
    model: str | None = None
    default_params: DefaultParams | None = None
    max_context_tokens: int | None = None
    is_default: bool | None = None
    enabled: bool | None = None
