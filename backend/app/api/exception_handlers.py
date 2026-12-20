"""API 层全局异常处理。

职责只有两个：
1. 把业务状态码映射成 HTTP 状态码；
2. 把所有异常统一转换成 `{ code, message, data }` 响应。

业务代码只抛 AppError，不感知 HTTP 状态码。
"""

from __future__ import annotations

import logging
import traceback
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.core.config import get_settings
from app.core.errors import AppError, ErrorCode
from app.schemas.common import ApiResponse

logger = logging.getLogger(__name__)

# 业务码 -> HTTP 状态码。
# Service 只抛业务码，HTTP 映射集中在这里维护，避免散落在 Router/Service 中。
_BUSINESS_CODE_TO_HTTP_STATUS: dict[ErrorCode, int] = {
    ErrorCode.VALIDATION_ERROR: 422,
    ErrorCode.RESOURCE_NOT_FOUND: 404,
    ErrorCode.RESOURCE_ALREADY_EXISTS: 409,
    ErrorCode.RESOURCE_IN_USE: 409,
    ErrorCode.RESOURCE_CONFLICT: 409,
    ErrorCode.RESOURCE_DISABLED: 409,
    ErrorCode.OPERATION_NOT_ALLOWED: 409,
    ErrorCode.UNSUPPORTED_OPERATION: 400,
    ErrorCode.DATA_VERSION_CONFLICT: 409,
    ErrorCode.IDEMPOTENCY_CONFLICT: 409,
    ErrorCode.QUOTA_EXCEEDED: 429,
    ErrorCode.RATE_LIMITED: 429,
    ErrorCode.OPERATION_FAILED: 400,
    ErrorCode.AUTH_INVALID_CREDENTIALS: 401,
    ErrorCode.AUTH_TOKEN_INVALID: 401,
    ErrorCode.AUTH_TOKEN_EXPIRED: 401,
    ErrorCode.AUTH_SESSION_REVOKED: 401,
    ErrorCode.ACCOUNT_DISABLED: 403,
    ErrorCode.ACCOUNT_LOCKED: 423,
    ErrorCode.FORBIDDEN: 403,
    ErrorCode.UNAUTHORIZED: 401,
    ErrorCode.LLM_CONFIG_INVALID: 422,
    ErrorCode.LLM_UPSTREAM_ERROR: 502,
    ErrorCode.LLM_UPSTREAM_TIMEOUT: 504,
    ErrorCode.LLM_UPSTREAM_RATE_LIMITED: 429,
    ErrorCode.CONTEXT_TOO_LONG: 422,
    ErrorCode.GENERATION_INTERRUPTED: 500,
    ErrorCode.GENERATION_IN_PROGRESS: 409,
    ErrorCode.UPSTREAM_SERVICE_ERROR: 502,
    ErrorCode.UPSTREAM_SERVICE_TIMEOUT: 504,
    ErrorCode.UPSTREAM_SERVICE_INVALID_RESPONSE: 502,
    ErrorCode.INTERNAL_ERROR: 500,
    ErrorCode.SERVICE_UNAVAILABLE: 503,
    ErrorCode.NOT_IMPLEMENTED: 501,
    ErrorCode.METHOD_NOT_ALLOWED: 405,
}

# FastAPI/Starlette 自己抛出的 HTTPException -> 响应体业务码。
_HTTP_STATUS_TO_BUSINESS_ERROR: dict[int, tuple[ErrorCode, str]] = {
    401: (ErrorCode.UNAUTHORIZED, "请先登录或重新登录"),
    403: (ErrorCode.FORBIDDEN, "没有权限执行该操作"),
    404: (ErrorCode.RESOURCE_NOT_FOUND, "请求的资源不存在"),
    405: (ErrorCode.METHOD_NOT_ALLOWED, "请求方法不被允许"),
    409: (ErrorCode.RESOURCE_CONFLICT, "请求资源发生冲突"),
}


def _http_status_for_business_code(code: int) -> int:
    """根据业务码得到 HTTP 状态码；未登记的 AppError 业务码默认按 400 处理。"""
    try:
        error_code = ErrorCode(code)
    except ValueError:
        return 400
    return _BUSINESS_CODE_TO_HTTP_STATUS.get(error_code, 400)


def _error_response(
    *,
    status_code: int,
    code: int,
    message: str,
    data: Any | None = None,
) -> JSONResponse:
    """用统一三字段结构构造异常响应；request_id 由中间件写入响应头。"""
    body = ApiResponse[Any](code=code, message=message, data=data).model_dump(mode="json")
    return JSONResponse(status_code=status_code, content=body)


async def handle_app_error(_request: Request, exc: Exception) -> JSONResponse:
    """处理 Service 主动抛出的业务异常。"""
    assert isinstance(exc, AppError)
    return _error_response(
        status_code=_http_status_for_business_code(exc.code),
        code=exc.code,
        message=exc.message,
        data=exc.data,
    )


async def handle_validation_error(_request: Request, exc: Exception) -> JSONResponse:
    """处理 Pydantic/FastAPI 参数校验错误。"""
    assert isinstance(exc, RequestValidationError)
    details = [
        {
            "field": ".".join([str(part) for part in error.get("loc", ()) if part != "body"])
            or "request",
            "message": error.get("msg", "Invalid value"),
        }
        for error in exc.errors()
    ]
    return _error_response(
        status_code=422,
        code=ErrorCode.VALIDATION_ERROR.value,
        message="请求参数校验失败",
        data=details,
    )


async def handle_http_exception(_request: Request, exc: Exception) -> JSONResponse:
    """处理 FastAPI/Starlette 抛出的 404、405 等框架异常。"""
    assert isinstance(exc, StarletteHTTPException)
    mapped = _HTTP_STATUS_TO_BUSINESS_ERROR.get(exc.status_code)
    if mapped is not None:
        error_code, message = mapped
    else:
        error_code = ErrorCode.HTTP_ERROR
        message = exc.detail if isinstance(exc.detail, str) else "请求处理失败"

    return _error_response(
        status_code=exc.status_code,
        code=error_code.value,
        message=message,
    )


async def handle_unexpected_error(_request: Request, exc: Exception) -> JSONResponse:
    """兜底未处理异常。

    生产环境 data 固定为 null，完整堆栈只写服务端日志；
    本地开发环境把异常类型、消息和堆栈放在 data 中，便于开发定位。
    """
    logger.exception("Unhandled application exception")
    settings = get_settings()
    debug_data: dict[str, str] | None = None
    if settings.expose_debug_errors:
        debug_data = {
            "exception_type": type(exc).__name__,
            "exception_message": str(exc),
            "traceback": "".join(traceback.format_exception(type(exc), exc, exc.__traceback__)),
        }

    return _error_response(
        status_code=500,
        code=ErrorCode.INTERNAL_ERROR.value,
        message="服务器内部错误",
        data=debug_data,
    )


def register_exception_handlers(app: FastAPI) -> None:
    """注册全局异常处理器，路由和 Service 中不再重复 try/except 拼响应。"""
    app.add_exception_handler(AppError, handle_app_error)
    app.add_exception_handler(RequestValidationError, handle_validation_error)
    app.add_exception_handler(StarletteHTTPException, handle_http_exception)
    app.add_exception_handler(Exception, handle_unexpected_error)
