"""LLM 调用层的公共数据结构和能力协议。

这一层只描述网关需要的值对象，不依赖 SQLAlchemy ORM 模型。
"""

from collections.abc import AsyncIterator, Sequence
from dataclasses import dataclass
from enum import StrEnum
from typing import Protocol


class LLMProtocol(StrEnum):
    """模型服务接口协议。"""

    chat_completions = "chat_completions"
    responses = "responses"


@dataclass(frozen=True)
class LLMDefaultParams:
    """运行时使用的模型生成参数。"""

    temperature: float | None = 0.7
    # 单次生成上限，包含推理模型产生的 reasoning token；不是预扣额度。
    max_tokens: int = 8192
    top_p: float | None = None
    timeout_seconds: int = 60


@dataclass(frozen=True)
class LLMRuntimeConfig:
    """LLM 网关运行配置，不包含任何持久化或用户归属字段。"""

    protocol: LLMProtocol
    base_url: str
    model: str
    default_params: LLMDefaultParams
    max_context_tokens: int | None = None


@dataclass(frozen=True)
class LLMMessage:
    """发送给模型的标准化消息。"""

    role: str
    content: str | None


@dataclass(frozen=True)
class LLMRequest:
    """与具体厂商协议无关的调用请求。"""

    messages: Sequence[LLMMessage]
    system_prompt: str | None = None
    temperature: float | None = None
    max_tokens: int | None = None
    top_p: float | None = None


@dataclass(frozen=True)
class LLMResult:
    """统一的非流式模型返回结果。"""

    content: str | None
    input_tokens: int = 0
    output_tokens: int = 0
    finish_reason: str | None = None


@dataclass(frozen=True)
class LLMTextDelta:
    """流式响应中的一个新增文本片段。"""

    text: str


@dataclass(frozen=True)
class LLMUsage:
    """模型返回的 token 用量。"""

    input_tokens: int = 0
    output_tokens: int = 0


@dataclass(frozen=True)
class LLMCompleted:
    """流式响应正常结束。"""

    finish_reason: str | None = None


LLMStreamEvent = LLMTextDelta | LLMUsage | LLMCompleted


class LLMAdapter(Protocol):
    """具体协议适配器必须实现的统一能力。"""

    async def complete(self, request: LLMRequest) -> LLMResult:
        """执行非流式调用。"""
        ...

    def stream(self, request: LLMRequest) -> AsyncIterator[LLMStreamEvent]:
        """执行流式调用。"""
        ...
