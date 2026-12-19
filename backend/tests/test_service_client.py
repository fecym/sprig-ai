"""服务间调用基础客户端测试。

通过 httpx.MockTransport 模拟下游服务，不启动真实网络。
"""

from __future__ import annotations

import httpx
import pytest

from app.core.context import reset_request_id, set_request_id
from app.core.error_codes import ErrorCode
from app.core.exceptions import AppError
from app.core.service_client import ServiceClient


@pytest.mark.asyncio
async def test_service_client_success_forwards_trace_and_service_headers() -> None:
    """成功调用：透传请求 ID，并携带调用方和服务 Token。"""
    captured_headers: dict[str, str] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured_headers.update(request.headers)
        return httpx.Response(
            200,
            json={"code": 0, "message": "success", "data": {"user_id": "u_001"}},
        )

    context_token = set_request_id("req_service_test")
    try:
        async with ServiceClient(
            service_name="user-service",
            base_url="http://user-service",
            caller_service="sprig-ai-backend",
            service_token="internal-secret",
            transport=httpx.MockTransport(handler),
        ) as client:
            data = await client.get("/api/v1/users/u_001")
    finally:
        reset_request_id(context_token)

    assert data == {"user_id": "u_001"}
    assert captured_headers["x-request-id"] == "req_service_test"
    assert captured_headers["x-caller-service"] == "sprig-ai-backend"
    assert captured_headers["x-service-token"] == "internal-secret"


@pytest.mark.asyncio
async def test_service_client_maps_business_error_to_app_error() -> None:
    """下游 200 但 code != 0 时，也要转换为当前服务的统一 AppError。"""

    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={"code": ErrorCode.LLM_UPSTREAM_ERROR, "message": "上游模型失败", "data": None},
        )

    async with ServiceClient(
        service_name="chat-service",
        base_url="http://chat-service",
        transport=httpx.MockTransport(handler),
    ) as client:
        with pytest.raises(AppError) as exc_info:
            await client.post("/api/v1/chat", json={"message": "hello"})

    error = exc_info.value
    assert error.status_code == 502
    assert error.code == ErrorCode.UPSTREAM_SERVICE_ERROR


@pytest.mark.asyncio
async def test_service_client_maps_invalid_response_shape() -> None:
    """下游返回非统一结构时，统一归类为下游响应格式错误。"""

    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"ok": True})

    async with ServiceClient(
        service_name="legacy-service",
        base_url="http://legacy-service",
        transport=httpx.MockTransport(handler),
    ) as client:
        with pytest.raises(AppError) as exc_info:
            await client.get("/api/v1/items")

    assert exc_info.value.status_code == 502
    assert exc_info.value.code == ErrorCode.UPSTREAM_SERVICE_ERROR


@pytest.mark.asyncio
async def test_service_client_maps_timeout_to_504() -> None:
    """下游读取超时应返回 504，而不是让原始 httpx 异常泄漏到 Router。"""

    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("upstream timeout", request=request)

    async with ServiceClient(
        service_name="slow-service",
        base_url="http://slow-service",
        timeout_seconds=0.1,
        transport=httpx.MockTransport(handler),
    ) as client:
        with pytest.raises(AppError) as exc_info:
            await client.get("/api/v1/slow")

    assert exc_info.value.status_code == 504
    assert exc_info.value.code == ErrorCode.UPSTREAM_SERVICE_TIMEOUT
