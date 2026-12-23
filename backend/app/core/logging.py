from __future__ import annotations

import json
import logging
import sys
from datetime import UTC, datetime
from logging.handlers import RotatingFileHandler
from pathlib import Path
from typing import Any

from app.core.config import BACKEND_ROOT, Settings
from app.core.context import get_request_id

_STRUCTURED_FIELDS = ("method", "path", "status_code", "duration_ms", "user_id")


class RequestContextFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        record.request_id = get_request_id()
        return True


class JsonFormatter(logging.Formatter):
    def __init__(self, settings: Settings) -> None:
        super().__init__()
        self._service = settings.app_name
        self._environment = settings.app_env.value

    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "timestamp": datetime.fromtimestamp(record.created, tz=UTC).isoformat(),
            "level": record.levelname,
            "service": self._service,
            "environment": self._environment,
            "logger": record.name,
            "message": record.getMessage(),
            "request_id": getattr(record, "request_id", "-"),
        }

        for field in _STRUCTURED_FIELDS:
            value = getattr(record, field, None)
            if value is not None:
                payload[field] = value

        if record.exc_info:
            payload["exception"] = self.formatException(record.exc_info)

        return json.dumps(payload, ensure_ascii=False, default=str)


class ConsoleFormatter(logging.Formatter):
    def __init__(self) -> None:
        super().__init__(
            fmt="%(asctime)s | %(levelname)-8s | %(name)s | %(request_id)s | %(message)s",
            datefmt="%Y-%m-%d %H:%M:%S",
        )


def _resolve_log_file_path(settings: Settings) -> Path:
    """相对路径统一以 backend 目录为基准，避免受启动目录影响。"""
    path = settings.log_file_path
    return path if path.is_absolute() else BACKEND_ROOT / path


def setup_logging(settings: Settings) -> None:
    root_logger = logging.getLogger()
    # 重新创建应用时关闭旧 handler，避免文件描述符泄漏或日志重复写入。
    for existing_handler in root_logger.handlers[:]:
        root_logger.removeHandler(existing_handler)
        existing_handler.close()
    root_logger.setLevel(settings.effective_log_level)

    formatter: logging.Formatter
    if settings.is_local:
        formatter = ConsoleFormatter()
    else:
        formatter = JsonFormatter(settings)

    console_handler = logging.StreamHandler(sys.stdout)
    console_handler.addFilter(RequestContextFilter())
    console_handler.setFormatter(formatter)
    root_logger.addHandler(console_handler)

    if settings.log_to_file:
        log_path = _resolve_log_file_path(settings)
        log_path.parent.mkdir(parents=True, exist_ok=True)
        file_handler = RotatingFileHandler(
            log_path,
            maxBytes=settings.log_file_max_bytes,
            backupCount=settings.log_file_backup_count,
            encoding="utf-8",
            delay=True,
        )
        file_handler.addFilter(RequestContextFilter())
        file_handler.setFormatter(formatter)
        root_logger.addHandler(file_handler)

    for logger_name in ("uvicorn", "uvicorn.error"):
        uvicorn_logger = logging.getLogger(logger_name)
        uvicorn_logger.handlers.clear()
        uvicorn_logger.propagate = True

    # Request completion is logged by RequestContextMiddleware with a consistent schema.
    logging.getLogger("uvicorn.access").disabled = True
