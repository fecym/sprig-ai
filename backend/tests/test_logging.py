"""文件日志配置测试。"""

import logging
from logging.handlers import RotatingFileHandler
from pathlib import Path

from app.core.config import Settings
from app.core.logging import setup_logging


def test_setup_logging_writes_rotating_file(tmp_path: Path) -> None:
    """开启 LOG_TO_FILE 后，日志应同时写入可轮转文件。"""
    log_file = tmp_path / "app.log"
    settings = Settings(
        app_env="local",
        log_to_file=True,
        log_file_path=log_file,
        log_file_max_bytes=1024,
        log_file_backup_count=2,
    )

    try:
        setup_logging(settings)
        root_logger = logging.getLogger()
        assert any(isinstance(handler, RotatingFileHandler) for handler in root_logger.handlers)

        logging.getLogger("test.file_logging").info("file logging works")
        for handler in root_logger.handlers:
            handler.flush()

        content = log_file.read_text(encoding="utf-8")
        assert "file logging works" in content
        assert "test.file_logging" in content
    finally:
        # 恢复为控制台日志，避免影响其他测试。
        setup_logging(Settings(app_env="local", log_to_file=False))
