from __future__ import annotations

from enum import StrEnum
from functools import lru_cache
from pathlib import Path

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_ROOT = Path(__file__).resolve().parents[2]


class AppEnvironment(StrEnum):
    LOCAL = "local"
    TEST = "test"
    STAGING = "staging"
    PRODUCTION = "production"


class Settings(BaseSettings):
    app_name: str = "Sprig AI API"
    app_version: str = "0.1.0"
    app_env: AppEnvironment = AppEnvironment.LOCAL
    debug: bool = True
    docs_enabled: bool = True
    api_v1_prefix: str = "/api/v1"
    log_level: str | None = None
    # 默认只输出控制台；开启后会同时写入按大小切割的文件。
    log_to_file: bool = False
    log_file_path: Path = BACKEND_ROOT / "logs" / "app.log"
    log_file_max_bytes: int = 10 * 1024 * 1024
    log_file_backup_count: int = 5
    database_url: str = "postgresql+asyncpg://sprig:sprig@localhost:5432/sprig_ai"
    # JWT 签名密钥。本地可用默认值快速启动，生产环境必须通过环境变量覆盖。
    jwt_secret_key: str = "local-development-only-change-before-production"
    access_token_expire_days: int = 1
    # LLM API 密钥加密密钥。留空时允许服务启动，但真正加密/解密 API Key 时会提示配置缺失。
    llm_api_key_encryption_key: SecretStr = SecretStr("")

    model_config = SettingsConfigDict(
        env_file=BACKEND_ROOT / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    @property
    def is_local(self) -> bool:
        return self.app_env is AppEnvironment.LOCAL

    @property
    def expose_debug_errors(self) -> bool:
        return self.is_local and self.debug

    @property
    def effective_log_level(self) -> str:
        if self.log_level:
            return self.log_level.upper()
        return "DEBUG" if self.is_local else "INFO"


@lru_cache
def get_settings() -> Settings:
    return Settings()
