"""服务间 HTTP 调用的最基础封装。

适用场景：未来某个业务需要调用另一个独立部署的后端服务。
单体内部 Service 之间应继续通过依赖注入直接调用，不要绕一圈再请求自己的 HTTP 接口。

该客户端统一处理：
- 下游服务 base_url 和超时时间；
- 透传当前请求的 X-Request-ID，便于跨服务追踪；
- 携带调用方标识和服务间 Token；
- 解析统一响应 `{ code, message, data }`；
- 将网络、超时、非零业务码统一转换为 AppError，由全局异常处理器返回标准错误。
"""

from __future__ import annotations

import logging
from typing import Any, cast

import httpx

from app.core.context import get_request_id
from app.core.error_codes import ErrorCode
from app.core.exceptions import AppError

logger = logging.getLogger(__name__)


class ServiceClient:
    """轻量服务间 HTTP 客户端，不绑定任何具体下游业务。"""

    def __init__(
        self,
        *,
        service_name: str,
        base_url: str,
        caller_service: str = "sprig-ai-backend",
        service_token: str | None = None,
        timeout_seconds: float = 5.0,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._service_name = service_name
        self._caller_service = caller_service
        self._service_token = service_token
        self._client = httpx.AsyncClient(
            base_url=base_url.rstrip("/"),
            timeout=timeout_seconds,
            transport=transport,
        )

    async def request[T](
        self,
        method: str,
        path: str,
        *,
        json: Any | None = None,
        params: dict[str, Any] | None = None,
    ) -> T:
        """发送下游请求并返回响应中的 data。

        下游返回 HTTP 非 2xx、超时、网络错误或 code != 0 时，
        都转换成 AppError 抛给当前请求的全局异常处理器。
        """
        headers = {
            "Accept": "application/json",
            "X-Caller-Service": self._caller_service,
        }
        request_id = get_request_id()
        if request_id and request_id != "-":
            # 把当前请求 ID 透传给下游，便于串联跨服务日志。
            headers["X-Request-ID"] = request_id
        if self._service_token:
            headers["X-Service-Token"] = self._service_token

        try:
            response = await self._client.request(
                method,
                path,
                json=json,
                params=params,
                headers=headers,
            )
            response.raise_for_status()
        except httpx.TimeoutException as exc:
            logger.warning(
                "服务调用超时 service=%s method=%s path=%s",
                self._service_name,
                method,
                path,
            )
            raise AppError(
                status_code=504,
                code=ErrorCode.UPSTREAM_SERVICE_TIMEOUT.value,
                message="下游服务响应超时，请稍后重试",
            ) from exc
        except httpx.RequestError as exc:
            logger.warning(
                "服务调用失败 service=%s method=%s path=%s error=%s",
                self._service_name,
                method,
                path,
                type(exc).__name__,
            )
            raise AppError(
                status_code=502,
                code=ErrorCode.UPSTREAM_SERVICE_ERROR.value,
                message="下游服务暂时不可用",
            ) from exc
        except httpx.HTTPStatusError as exc:
            logger.warning(
                "服务返回非成功状态 service=%s method=%s path=%s status=%s",
                self._service_name,
                method,
                path,
                exc.response.status_code,
            )
            raise AppError(
                status_code=502,
                code=ErrorCode.UPSTREAM_SERVICE_ERROR.value,
                message="下游服务返回异常",
            ) from exc

        try:
            payload = response.json()
        except ValueError as exc:
            logger.warning("服务响应不是合法 JSON service=%s path=%s", self._service_name, path)
            raise AppError(
                status_code=502,
                code=ErrorCode.UPSTREAM_SERVICE_ERROR.value,
                message="下游服务响应格式错误",
            ) from exc

        # 下游必须遵循统一响应契约，避免不同服务各自定义返回格式。
        if (
            not isinstance(payload, dict)
            or "code" not in payload
            or "message" not in payload
            or "data" not in payload
            or not isinstance(payload["code"], int)
        ):
            logger.warning("服务响应不符合统一结构 service=%s path=%s", self._service_name, path)
            raise AppError(
                status_code=502,
                code=ErrorCode.UPSTREAM_SERVICE_ERROR.value,
                message="下游服务响应格式错误",
            )

        if payload["code"] != ErrorCode.SUCCESS.value:
            # 不把下游原始错误直接暴露给当前调用方，只记录服务端日志。
            logger.warning(
                "服务返回业务错误 service=%s path=%s code=%s",
                self._service_name,
                path,
                payload["code"],
            )
            raise AppError(
                status_code=502,
                code=ErrorCode.UPSTREAM_SERVICE_ERROR.value,
                message="下游服务返回异常",
            )

        return cast(T, payload["data"])

    async def get[T](
        self,
        path: str,
        *,
        params: dict[str, Any] | None = None,
    ) -> T:
        return await self.request("GET", path, params=params)

    async def post[T](
        self,
        path: str,
        *,
        json: Any | None = None,
    ) -> T:
        return await self.request("POST", path, json=json)

    async def aclose(self) -> None:
        """释放底层 httpx 连接池。"""
        await self._client.aclose()

    async def __aenter__(self) -> ServiceClient:
        return self

    async def __aexit__(self, *_args: object) -> None:
        await self.aclose()
