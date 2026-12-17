from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health_check_uses_standard_response() -> None:
    response = client.get("/api/v1/health")

    assert response.status_code == 200
    assert response.headers["X-Request-ID"].startswith("req_")

    body = response.json()
    assert body["status_code"] == 200
    assert body["message"] == "success"
    assert body["error"] is None
    assert body["request_id"] == response.headers["X-Request-ID"]
    assert body["data"] == {
        "status": "ok",
        "service": "Sprig AI API",
        "version": "0.1.0",
        "environment": "local",
    }


def test_request_id_is_preserved() -> None:
    response = client.get("/api/v1/health", headers={"X-Request-ID": "req_test_123"})

    assert response.headers["X-Request-ID"] == "req_test_123"
    assert response.json()["request_id"] == "req_test_123"


def test_not_found_uses_standard_error_response() -> None:
    response = client.get("/api/v1/not-found")

    assert response.status_code == 404
    body = response.json()
    assert body["status_code"] == 404
    assert body["data"] is None
    assert body["error"]["code"] == "RESOURCE_NOT_FOUND"
    assert body["request_id"] == response.headers["X-Request-ID"]
