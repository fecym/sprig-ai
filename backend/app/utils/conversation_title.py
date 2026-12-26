"""从助手回复内容中提取会话自动标题。

第一阶段不额外调用 LLM 生成标题，采用确定性规则：
1. 优先使用回复前几行中的 Markdown 标题；
2. 否则跳过代码块，取第一段有效正文的第一句话；
3. 清理 Markdown 标记和首尾标点，并限制最大长度。
"""

from __future__ import annotations

import re

_MARKDOWN_HEADING = re.compile(r"^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$")
_FENCED_CODE_BLOCK = re.compile(r"```[\s\S]*?```")
_LINK = re.compile(r"\[([^\]]+)\]\([^)]+\)")
_GENERIC_OPENERS = {
    "当然可以",
    "好的",
    "没问题",
    "可以",
    "当然",
    "这是一个好问题",
}
# 这些开场白通常只表达礼貌或过渡，不代表会话主题，应继续寻找第一段正文。
_CONVERSATIONAL_PREFIXES = re.compile(
    r"^(当然可以|好的|没问题|可以的?|可以|当然|建议如下)(?:[，,。.!！?？]|$)"
)
_GENERIC_ONLY_LINE = re.compile(r"^(建议如下|先给结论|结论|答案是)[:：]?\s*$")
_LEADING_CONVERSATIONAL_CONTEXT = re.compile(r"^.{0,12}[，,](?:我们|先|来|一起)")
_SENTENCE_END = re.compile(r"[。！？!?]")


def _sanitize_title_candidate(value: str) -> str | None:
    """清理模型回复中的标题候选文本。"""
    title = re.sub(r"\s+", " ", value.replace("\r", "\n")).strip()
    title = re.sub(r"^(标题|主题)[:：]\s*", "", title)
    title = re.sub(r"^(先给结论|结论|答案是)[:：]\s*", "", title)
    title = title.strip("「『“\"'‘")
    title = title.rstrip("」』”\"'’")
    title = title.strip(" ,，。.!！?？;；:：、")
    if not title:
        return None

    if len(title) > 30:
        first_clause = re.split(r"[，,；;：:]", title, maxsplit=1)[0].strip()
        if len(first_clause) >= 6:
            title = first_clause
    if len(title) > 30:
        title = title[:30].rstrip()
    title = title.strip(" ,，。.!！?？;；:：、")
    return title if len(title) >= 2 else None


def _is_conversational_opener(line: str) -> bool:
    """识别礼貌开场白，避免把“当然可以”等句子作为标题。"""
    normalized = re.sub(r"[*_`~]", "", line).strip()
    return bool(
        _CONVERSATIONAL_PREFIXES.match(normalized)
        or _GENERIC_ONLY_LINE.match(normalized)
        or _LEADING_CONVERSATIONAL_CONTEXT.match(normalized)
        or re.match(r"^来[，,]", normalized)
    )


def derive_conversation_title(content: str, *, max_length: int = 30) -> str | None:
    """从助手回复文本提取标题；无法提取时返回 None。"""
    normalized = content.replace("\r\n", "\n").replace("\r", "\n").strip()
    if not normalized:
        return None

    # Markdown 标题通常已经是模型主动归纳出的主题，优先使用。
    for line in normalized.split("\n")[:10]:
        heading_match = _MARKDOWN_HEADING.match(line)
        if heading_match:
            title = _sanitize_title_candidate(heading_match.group(1))
            if title:
                return title[:max_length].strip() or None

    # 代码块可能是回复主体，但不是标题；只有代码而没有说明文字时返回 None。
    without_code_blocks = _FENCED_CODE_BLOCK.sub("\n", normalized)
    for raw_line in without_code_blocks.split("\n"):
        line = raw_line.strip()
        if not line or line.startswith("```") or re.fullmatch(r"([-*_]\s*){3,}", line):
            continue

        line = re.sub(r"^>\s*", "", line)
        line = re.sub(r"^[-*+]\s+", "", line)
        line = re.sub(r"^\d+[.)、]\s*", "", line)
        line = _LINK.sub(r"\1", line)
        line = re.sub(r"[*_`~]", "", line)
        line = re.sub(r"\s+", " ", line).strip()
        if not line:
            continue

        first_sentence = _SENTENCE_END.split(line, maxsplit=1)[0].strip() or line
        without_opener = re.sub(r"^(当然可以|好的|没问题|可以)[，,：:]\s*", "", first_sentence)
        candidate = _sanitize_title_candidate(without_opener)
        if not candidate or _is_conversational_opener(first_sentence):
            continue
        if candidate in _GENERIC_OPENERS:
            continue
        return candidate[:max_length].rstrip() or None

    return None
