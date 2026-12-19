"""业务异常基类。

Service 只需要抛出 AppError，不负责拼接 HTTP 响应。
所有 AppError 会由 FastAPI 的全局异常处理器统一转换为
`{ code, message, data }` 响应。
"""

from __future__ import annotations

from typing import Any


class AppError(Exception):
    """可以直接暴露给 API 调用方的业务异常。"""

    def __init__(
        self,
        *,
        status_code: int,
        code: int,
        message: str,
        data: Any | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        # 错误场景下的 data 可用于字段校验详情或本地开发调试信息。
        self.data = data
