"""统一响应模型和响应构造函数。

所有普通 JSON 接口统一返回：
`{ "code": 0, "message": "success", "data": ... }`

HTTP 状态码继续表达真实的协议状态；业务成功与失败由 code 是否等于 0 判断。
请求追踪 ID 通过响应头 `X-Request-ID` 返回，不再重复放入响应体。
"""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel

from app.core.error_codes import ErrorCode


class ApiResponse[T](BaseModel):
    code: int
    message: str
    data: T | None = None


def success_response[T](
    data: T | None = None,
    *,
    message: str = "success",
) -> ApiResponse[T]:
    return ApiResponse[T](
        code=ErrorCode.SUCCESS.value,
        message=message,
        data=data,
    )


def failure_response(
    *,
    code: int,
    message: str,
    data: Any | None = None,
) -> ApiResponse[Any]:
    return ApiResponse[Any](
        code=code,
        message=message,
        data=data,
    )
