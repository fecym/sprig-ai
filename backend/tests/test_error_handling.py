from fastapi.testclient import TestClient

from app.main import create_app


def test_local_unhandled_exception_exposes_debug_details() -> None:
    test_app = create_app()

    @test_app.get("/_test/error", include_in_schema=False)
    async def trigger_error() -> None:
        raise RuntimeError("local debugging failure")

    with TestClient(test_app, raise_server_exceptions=False) as client:
        response = client.get("/_test/error")

    assert response.status_code == 500
    body = response.json()
    assert body["status_code"] == 500
    assert body["message"] == "服务器内部错误"
    assert body["error"]["code"] == "INTERNAL_ERROR"
    assert body["debug"]["exception_type"] == "RuntimeError"
    assert body["debug"]["exception_message"] == "local debugging failure"
    assert "Traceback" in body["debug"]["traceback"]
