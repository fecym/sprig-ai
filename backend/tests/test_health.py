from fastapi.testclient import TestClient

from app.core.error_codes import ErrorCode
from app.main import app

client = TestClient(app)


def test_health_check_uses_standard_response() -> None:
    response = client.get("/api/v1/health")

    assert response.status_code == 200
    assert response.headers["X-Request-ID"].startswith("req_")

    body = response.json()
    # 对外 JSON 只允许包含 code、message、data 三个顶层字段。
    assert set(body) == {"code", "message", "data"}
    assert body["code"] == ErrorCode.SUCCESS
    assert body["message"] == "success"
    assert body["data"] == {
        "status": "ok",
        "service": "Sprig AI API",
        "version": "0.1.0",
        "environment": "local",
    }


def test_request_id_is_preserved_in_header() -> None:
    response = client.get("/api/v1/health", headers={"X-Request-ID": "req_test_123"})

    assert response.headers["X-Request-ID"] == "req_test_123"
    assert "request_id" not in response.json()


def test_not_found_uses_standard_error_response() -> None:
    response = client.get("/api/v1/not-found")

    assert response.status_code == 404
    body = response.json()
    assert set(body) == {"code", "message", "data"}
    assert body["code"] == ErrorCode.RESOURCE_NOT_FOUND
    assert body["data"] is None
    assert body["message"] == "请求的资源不存在"
