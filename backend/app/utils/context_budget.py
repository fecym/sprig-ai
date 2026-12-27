"""聊天上下文 token 预算估算与历史裁剪工具。

项目第一阶段不绑定某个厂商的 tokenizer，因此使用保守的字符估算：
- CJK 字符大致按 1 个 token 计；
- 其他字符按 4 个字符约 1 个 token 计；
- 每条消息额外计入固定协议开销。

这个估算不能替代厂商 tokenizer，但足以在发请求前拦住明显超限的消息，
并按完整问答轮次释放历史上下文空间。
"""

from __future__ import annotations

from collections.abc import Sequence

from app.llm.types import LLMMessage

# 角色、分隔符和协议包装带来的近似 token 开销。
MESSAGE_OVERHEAD_TOKENS = 4

_CJK_RANGES = (
    (0x3400, 0x4DBF),  # CJK Extension A
    (0x4E00, 0x9FFF),  # CJK Unified Ideographs
    (0xF900, 0xFAFF),  # CJK Compatibility Ideographs
    (0x3040, 0x30FF),  # Hiragana / Katakana
    (0xAC00, 0xD7AF),  # Hangul Syllables
)


def _is_cjk(char: str) -> bool:
    """判断字符是否属于按单个 token 估算的东亚文字范围。"""
    code_point = ord(char)
    return any(start <= code_point <= end for start, end in _CJK_RANGES)


def estimate_text_tokens(text: str | None) -> int:
    """估算一段文本的 token 数，用于发送前的上下文预算控制。"""
    if not text:
        return 0

    cjk_count = 0
    other_count = 0
    for char in text:
        if _is_cjk(char):
            cjk_count += 1
        elif not char.isspace():
            other_count += 1
    return cjk_count + (other_count + 3) // 4


def estimate_message_tokens(message: LLMMessage) -> int:
    """估算单条消息的 token 数，包含消息结构开销。"""
    return MESSAGE_OVERHEAD_TOKENS + estimate_text_tokens(message.content)


def estimate_messages_tokens(messages: Sequence[LLMMessage]) -> int:
    """估算一组消息的总 token 数。"""
    return sum(estimate_message_tokens(message) for message in messages)


def trim_history_to_token_budget(
    history: Sequence[LLMMessage],
    token_budget: int,
) -> list[LLMMessage]:
    """按完整问答轮次裁剪历史，优先保留最近的消息。

    入参 history 必须按时间正序排列。裁剪从最新一轮开始向前尝试，
    一旦某一轮放不下就停止，避免为了塞入旧消息而留下不完整的最新上下文。
    """
    if token_budget <= 0 or not history:
        return []

    # 一个回合通常由用户消息 + 助手回复组成；连续用户消息会跟随它们后面的助手回复归为一组。
    turns: list[list[LLMMessage]] = []
    current_turn: list[LLMMessage] = []
    for message in history:
        current_turn.append(message)
        if message.role == "assistant":
            turns.append(current_turn)
            current_turn = []
    if current_turn:
        turns.append(current_turn)

    kept_reversed: list[list[LLMMessage]] = []
    used_tokens = 0
    for turn in reversed(turns):
        turn_tokens = estimate_messages_tokens(turn)
        if used_tokens + turn_tokens > token_budget:
            break
        kept_reversed.append(turn)
        used_tokens += turn_tokens

    return [message for turn in reversed(kept_reversed) for message in turn]
