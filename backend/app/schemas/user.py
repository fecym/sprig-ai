from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class UserCreateRequest(BaseModel):
    username: str = Field(..., min_length=3, max_length=50)
    phone: str = Field(..., max_length=11, min_length=11)
    display_name: str = Field(..., min_length=2, max_length=50)
    password: str = Field(..., max_length=100)

    model_config = ConfigDict(
        from_attributes=True,  # 允许从 orm 对象属性中行取值
        populate_by_name=True,  # alias / 字段名兼容
    )


class UserLoginRequest(BaseModel):
    username: str = Field(..., min_length=3, max_length=50)
    password: str = Field(..., min_length=8, max_length=100)


class UserOut(BaseModel):
    id: UUID
    username: str
    phone: str
    display_name: str
    avatar_url: str | None
    status: str

    model_config = ConfigDict(
        from_attributes=True,  # 允许从 orm 对象属性中行取值
        populate_by_name=True,  # alias / 字段名兼容
    )


class UserLoginOut(BaseModel):
    access_token: str
    user: UserOut
