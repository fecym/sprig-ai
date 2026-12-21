"""API Schema 公共基类和统一成功响应模型。

接口 JSON 字段统一使用 camelCase，Python 内部字段继续使用 snake_case；
Pydantic 通过 alias_generator 完成序列化和反序列化，不让前端处理命名转换。
"""

from __future__ import annotations

from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel

from app.core.errors import ErrorCode


class CamelModel(BaseModel):
    """所有对外 API Schema 的基类。

    - Python 属性使用 snake_case；
    - JSON 请求/响应字段自动转换为 camelCase；
    - populate_by_name=True 允许内部代码继续用 Python 字段名构造模型。
    """

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        from_attributes=True,
    )


class ApiResponse[T](CamelModel):
    """统一响应结构：{ code, message, data }。"""

    code: int
    message: str
    data: T | None = None


def success_response[T](
    data: T | None = None,
    *,
    message: str = "success",
) -> ApiResponse[T]:
    """构造成功响应，业务码固定为 0。"""
    return ApiResponse[T](
        code=ErrorCode.SUCCESS.value,
        message=message,
        data=data,
    )
