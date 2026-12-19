"""项目全局异常处理。

业务代码只负责抛出 AppError 或让未预期异常继续向上抛：
- AppError：转换为对应的 HTTP 状态码和业务 code；
- RequestValidationError：统一转换为 422 + VALIDATION_ERROR；
- StarletteHTTPException：统一转换 404/405 等框架异常；
- Exception：记录完整日志，生产环境不暴露内部细节，本地开发把调试信息放入 data。

这样 Router 和 Service 中不需要重复写 try/except 来拼装错误响应；
Service 中的 try/except 仅用于数据库事务 rollback。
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
from app.core.error_codes import ErrorCode
from app.core.exceptions import AppError
from app.schemas.common import failure_response

logger = logging.getLogger(__name__)


def _json_error(
    *,
    status_code: int,
    code: int,
    message: str,
    data: Any | None = None,
) -> JSONResponse:
    """构造统一异常响应；request_id 由 RequestContextMiddleware 写入响应头。"""
    body = failure_response(code=code, message=message, data=data).model_dump(mode="json")
    return JSONResponse(status_code=status_code, content=body)


async def handle_app_error(_request: Request, exc: Exception) -> JSONResponse:
    """把 Service 主动抛出的 AppError 转成统一响应。"""
    assert isinstance(exc, AppError)
    return _json_error(
        status_code=exc.status_code,
        code=exc.code,
        message=exc.message,
        data=exc.data,
    )


async def handle_validation_error(_request: Request, exc: Exception) -> JSONResponse:
    """把 Pydantic/FastAPI 参数校验错误整理为可定位字段的 data 列表。"""
    assert isinstance(exc, RequestValidationError)
    details = []
    for error in exc.errors():
        location = [str(part) for part in error.get("loc", ()) if part != "body"]
        details.append(
            {
                "field": ".".join(location) or "request",
                "message": error.get("msg", "Invalid value"),
            }
        )
    return _json_error(
        status_code=422,
        code=ErrorCode.VALIDATION_ERROR.value,
        message="请求参数校验失败",
        data=details,
    )


async def handle_http_exception(_request: Request, exc: Exception) -> JSONResponse:
    """统一 FastAPI/Starlette 抛出的 404、405 等 HTTP 异常。"""
    assert isinstance(exc, StarletteHTTPException)
    status_code_map = {
        401: (ErrorCode.AUTH_TOKEN_INVALID.value, "登录状态无效，请重新登录"),
        403: (ErrorCode.FORBIDDEN.value, "没有权限执行该操作"),
        404: (ErrorCode.RESOURCE_NOT_FOUND.value, "请求的资源不存在"),
        405: (ErrorCode.METHOD_NOT_ALLOWED.value, "请求方法不被允许"),
        409: (ErrorCode.RESOURCE_CONFLICT.value, "请求资源发生冲突"),
    }
    if exc.status_code in status_code_map:
        code, message = status_code_map[exc.status_code]
    else:
        code = ErrorCode.HTTP_ERROR.value
        message = exc.detail if isinstance(exc.detail, str) else "请求处理失败"

    return _json_error(status_code=exc.status_code, code=code, message=message)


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

    return _json_error(
        status_code=500,
        code=ErrorCode.INTERNAL_ERROR.value,
        message="服务器内部错误",
        data=debug_data,
    )


def register_exception_handlers(app: FastAPI) -> None:
    """在应用工厂中注册全局异常处理器。"""
    app.add_exception_handler(AppError, handle_app_error)
    app.add_exception_handler(RequestValidationError, handle_validation_error)
    app.add_exception_handler(StarletteHTTPException, handle_http_exception)
    app.add_exception_handler(Exception, handle_unexpected_error)
