"""示例模块的 API Schema。

这些 Pydantic 模型只负责 HTTP 入参校验和响应序列化，
不会直接作为数据库模型或领域实体使用。
"""

from __future__ import annotations

from datetime import datetime
from typing import Self
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator


class DemoNoteCreate(BaseModel):
    """创建示例记录的请求体。"""

    title: str = Field(min_length=1, max_length=100, description="示例标题")
    content: str = Field(default="", max_length=5000, description="示例内容")
    is_published: bool = Field(default=False, description="是否发布")


class DemoNoteUpdate(BaseModel):
    """部分更新请求体；未传字段由 Service 保留原值。"""

    title: str | None = Field(default=None, min_length=1, max_length=100)
    content: str | None = Field(default=None, max_length=5000)
    is_published: bool | None = None

    @model_validator(mode="after")
    def ensure_at_least_one_field(self) -> Self:
        """拒绝空对象更新，避免执行一次没有意义的写事务。"""
        if self.title is None and self.content is None and self.is_published is None:
            raise ValueError("至少提供一个需要更新的字段")
        return self


class DemoNoteRead(BaseModel):
    """返回给前端的示例记录结构。"""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    title: str
    content: str
    is_published: bool
    created_at: datetime
    updated_at: datetime


class DemoNoteListData(BaseModel):
    """列表响应中的 data 部分，与前端接口契约保持一致。"""

    items: list[DemoNoteRead]
    next_cursor: str | None = None
