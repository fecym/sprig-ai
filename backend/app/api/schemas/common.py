from __future__ import annotations

from typing import Any

from pydantic import BaseModel

from app.core.context import get_request_id


class ErrorInfo(BaseModel):
    code: str
    details: Any | None = None


class ApiResponse[T](BaseModel):
    status_code: int
    message: str
    data: T | None = None
    error: ErrorInfo | None = None
    request_id: str


def success_response[T](
    data: T | None = None,
    *,
    message: str = "success",
    status_code: int = 200,
) -> ApiResponse[T]:
    return ApiResponse[T](
        status_code=status_code,
        message=message,
        data=data,
        error=None,
        request_id=get_request_id(),
    )


def failure_response(
    *,
    status_code: int,
    code: str,
    message: str,
    details: Any | None = None,
) -> ApiResponse[None]:
    return ApiResponse[None](
        status_code=status_code,
        message=message,
        data=None,
        error=ErrorInfo(code=code, details=details),
        request_id=get_request_id(),
    )
