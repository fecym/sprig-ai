"""全局异常处理测试。

重点验证：Service 只抛业务码，HTTP 状态码由 API 层全局处理器根据业务码映射。
"""

import pytest
from fastapi.testclient import TestClient

from app.core.errors import AppError, ErrorCode
from app.main import create_app


@pytest.mark.parametrize(
    ("error_code", "expected_http_status"),
    [
        (ErrorCode.VALIDATION_ERROR, 422),
        (ErrorCode.RESOURCE_NOT_FOUND, 404),
        (ErrorCode.RESOURCE_ALREADY_EXISTS, 409),
        (ErrorCode.RATE_LIMITED, 429),
        (ErrorCode.LLM_UPSTREAM_ERROR, 502),
        (ErrorCode.UPSTREAM_SERVICE_TIMEOUT, 504),
        (ErrorCode.INTERNAL_ERROR, 500),
    ],
)
def test_app_error_derives_http_status_from_business_code(
    error_code: ErrorCode,
    expected_http_status: int,
) -> None:
    """AppError 不携带 status_code，由全局异常处理器统一映射 HTTP 状态。"""
    test_app = create_app()

    @test_app.get("/_test/business-error", include_in_schema=False)
    async def trigger_business_error() -> None:
        raise AppError(code=error_code, message="业务异常")

    with TestClient(test_app, raise_server_exceptions=False) as client:
        response = client.get("/_test/business-error")

    assert response.status_code == expected_http_status
    assert response.json() == {
        "code": error_code.value,
        "message": "业务异常",
        "data": None,
    }


def test_unknown_business_code_defaults_to_http_400() -> None:
    """未登记的业务码默认按 400 返回；新业务码应同步更新映射表。"""
    test_app = create_app()

    @test_app.get("/_test/unknown-business-error", include_in_schema=False)
    async def trigger_unknown_business_error() -> None:
        raise AppError(code=29999, message="未知业务异常")

    with TestClient(test_app, raise_server_exceptions=False) as client:
        response = client.get("/_test/unknown-business-error")

    assert response.status_code == 400
    assert response.json()["code"] == 29999


def test_local_unhandled_exception_exposes_debug_details_in_data() -> None:
    test_app = create_app()

    @test_app.get("/_test/error", include_in_schema=False)
    async def trigger_error() -> None:
        raise RuntimeError("local debugging failure")

    with TestClient(test_app, raise_server_exceptions=False) as client:
        response = client.get("/_test/error")

    assert response.status_code == 500
    body = response.json()
    assert set(body) == {"code", "message", "data"}
    assert body["code"] == ErrorCode.INTERNAL_ERROR
    assert body["message"] == "服务器内部错误"
    # 本地开发把完整调试信息放在 data 中，生产环境该字段为 null。
    assert body["data"]["exception_type"] == "RuntimeError"
    assert body["data"]["exception_message"] == "local debugging failure"
    assert "Traceback" in body["data"]["traceback"]
