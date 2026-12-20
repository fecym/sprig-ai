"""统一成功响应模型。

所有普通 JSON 接口成功时统一返回：
`{ "code": 0, "message": "success", "data": ... }`

异常响应由 API 层全局异常处理器生成，保持同样的三字段结构。
"""

from __future__ import annotations

from pydantic import BaseModel

from app.core.errors import ErrorCode


class ApiResponse[T](BaseModel):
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
