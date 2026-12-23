"""模型调用层的公共数据结构和能力协议。"""

from dataclasses import dataclass


@dataclass(frozen=True)
class LLMMessage:
    """发送给模型的统一消息结构。"""

    role: str
    content: str | None


@dataclass(frozen=True)
class LLMResult:
    """模型调用返回给业务层的统一完整结果。

    同步调用直接返回它；SSE 调用在所有文本片段收齐后，也会组装成它，
    再交给共享的 GenerationLifecycle 保存最终消息。
    """

    content: str | None
    input_tokens: int = 0
    output_tokens: int = 0
    finish_reason: str | None = None


@dataclass(frozen=True)
class LLMTextDelta:
    """流式响应中的一个新增文本片段，不是完整全文。"""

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
