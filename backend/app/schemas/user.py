from datetime import datetime
from typing import Self
from uuid import UUID

from pydantic import Field, field_validator, model_validator

from app.schemas.common import CamelModel


class UserCreateRequest(CamelModel):
    """注册请求；用户名和手机号至少提供一个。"""

    username: str | None = Field(default=None, min_length=3, max_length=50)
    phone: str | None = Field(default=None, min_length=11, max_length=11)
    display_name: str | None = Field(default=None, max_length=50)
    password: str = Field(..., min_length=8, max_length=100)

    @field_validator("username", "phone", "display_name", mode="before")
    @classmethod
    def normalize_optional_text(cls, value: object) -> object:
        """前端可选字段传空字符串时，统一当作未填写。"""
        if isinstance(value, str):
            stripped = value.strip()
            return stripped or None
        return value

    @model_validator(mode="after")
    def validate_identifier(self) -> Self:
        """用户名和手机号不能同时为空，否则后续无法登录。"""
        if not self.username and not self.phone:
            raise ValueError("用户名和手机号至少填写一个")
        return self


class UserLoginRequest(CamelModel):
    username: str = Field(..., min_length=3, max_length=50)
    password: str = Field(..., min_length=8, max_length=100)


class UserOut(CamelModel):
    id: UUID
    username: str | None
    phone: str | None
    display_name: str
    avatar_url: str | None = None
    status: str
    created_at: datetime


class UserLoginOut(CamelModel):
    access_token: str
    user: UserOut


class UserUpdateRequest(CamelModel):
    display_name: str | None = Field(...)
    avatar_url: str | None = None
    status: str | None = Field(default="active")
    phone: str | None = Field(None)
