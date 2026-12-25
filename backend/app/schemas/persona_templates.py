"""性格模板接口 Schema。"""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from pydantic import Field

from app.schemas.common import CamelModel


class PersonaTemplateOut(CamelModel):
    """返回给前端的性格模板。"""

    id: UUID
    key: str
    name: str
    description: str
    highlights: list[str]
    persona_prompt: str
    is_builtin: bool
    is_default: bool
    is_editable: bool
    is_deletable: bool
    created_at: datetime
    updated_at: datetime


class PersonaTemplateListOut(CamelModel):
    """模板列表响应结构。"""

    items: list[PersonaTemplateOut]
    next_cursor: str | None = None


class PersonaTemplateCreateRequest(CamelModel):
    """创建用户自定义性格模板。"""

    name: str = Field(..., min_length=1, max_length=100)
    description: str = Field(default="", max_length=500)
    highlights: list[str] = Field(default_factory=list, max_length=8)
    persona_prompt: str = Field(..., min_length=1, max_length=4000)


class PersonaTemplateUpdateRequest(CamelModel):
    """更新用户自定义性格模板；名称和 key 创建后不可修改。"""

    description: str | None = Field(default=None, max_length=500)
    highlights: list[str] | None = Field(default=None, max_length=8)
    persona_prompt: str | None = Field(default=None, min_length=1, max_length=4000)
