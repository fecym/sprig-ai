from datetime import datetime
from uuid import UUID

from pydantic import Field

from app.schemas.common import CamelModel


class UserCreateRequest(CamelModel):
    username: str = Field(..., min_length=3, max_length=50)
    phone: str = Field(..., max_length=11, min_length=11)
    display_name: str = Field(..., min_length=2, max_length=50)
    password: str = Field(..., max_length=100)


class UserLoginRequest(CamelModel):
    username: str = Field(..., min_length=3, max_length=50)
    password: str = Field(..., min_length=8, max_length=100)


class UserOut(CamelModel):
    id: UUID
    username: str
    phone: str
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
