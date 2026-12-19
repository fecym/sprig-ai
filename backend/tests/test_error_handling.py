from fastapi.testclient import TestClient

from app.core.error_codes import ErrorCode
from app.main import create_app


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
