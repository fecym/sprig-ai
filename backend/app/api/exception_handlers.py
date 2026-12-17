from __future__ import annotations

import logging
import traceback
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.api.schemas.common import failure_response
from app.core.config import get_settings
from app.core.exceptions import AppError, CommonErrorCode

logger = logging.getLogger(__name__)


def _json_error(
    *,
    status_code: int,
    code: str,
    message: str,
    details: Any | None = None,
    debug: dict[str, str] | None = None,
) -> JSONResponse:
    response_model = failure_response(
        status_code=status_code,
        code=code,
        message=message,
        details=details,
    )
    content = response_model.model_dump(mode="json")
    if debug is not None:
        content["debug"] = debug
    return JSONResponse(status_code=status_code, content=content)


async def handle_app_error(_request: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, AppError)
    return _json_error(
        status_code=exc.status_code,
        code=exc.code,
        message=exc.message,
        details=exc.details,
    )


async def handle_validation_error(_request: Request, exc: Exception) -> JSONResponse:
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
        code=CommonErrorCode.VALIDATION_ERROR.value,
        message="请求参数校验失败",
        details=details,
    )


async def handle_http_exception(_request: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, StarletteHTTPException)
    if exc.status_code == 404:
        code = CommonErrorCode.RESOURCE_NOT_FOUND.value
        message = "请求的资源不存在"
    elif exc.status_code == 405:
        code = CommonErrorCode.METHOD_NOT_ALLOWED.value
        message = "请求方法不被允许"
    else:
        code = CommonErrorCode.HTTP_ERROR.value
        message = exc.detail if isinstance(exc.detail, str) else "请求处理失败"

    return _json_error(status_code=exc.status_code, code=code, message=message)


async def handle_unexpected_error(_request: Request, exc: Exception) -> JSONResponse:
    logger.exception("Unhandled application exception")
    settings = get_settings()
    debug = None
    if settings.expose_debug_errors:
        debug = {
            "exception_type": type(exc).__name__,
            "exception_message": str(exc),
            "traceback": "".join(traceback.format_exception(type(exc), exc, exc.__traceback__)),
        }

    return _json_error(
        status_code=500,
        code=CommonErrorCode.INTERNAL_ERROR.value,
        message="服务器内部错误",
        debug=debug,
    )


def register_exception_handlers(app: FastAPI) -> None:
    app.add_exception_handler(AppError, handle_app_error)
    app.add_exception_handler(RequestValidationError, handle_validation_error)
    app.add_exception_handler(StarletteHTTPException, handle_http_exception)
    app.add_exception_handler(Exception, handle_unexpected_error)
