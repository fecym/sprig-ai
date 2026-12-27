"""用户注册和单会话登录的接口集成测试。"""

from collections.abc import AsyncIterator
from uuid import UUID

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool

from app.core.errors import ErrorCode
from app.db.base import Base
from app.db.session import get_db_session
from app.main import create_app


@pytest.fixture
async def auth_client() -> AsyncIterator[AsyncClient]:
    """使用独立 SQLite 内存库覆盖真实 Session，其余认证链路保持真实实现。"""
    engine = create_async_engine(
        "sqlite+aiosqlite:///:memory:",
        poolclass=StaticPool,
    )
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)

    session_factory = async_sessionmaker(engine, expire_on_commit=False)

    async def override_get_db_session() -> AsyncIterator[AsyncSession]:
        async with session_factory() as session:
            yield session

    test_app = create_app()
    test_app.dependency_overrides[get_db_session] = override_get_db_session
    transport = ASGITransport(app=test_app)

    async with AsyncClient(transport=transport, base_url="http://test") as client:
        yield client

    await engine.dispose()


@pytest.mark.asyncio
async def test_register_and_login_flow(auth_client: AsyncClient) -> None:
    """注册应生成 UUID、允许头像为空，并支持用户名/手机号两种登录标识。"""
    register_payload = {
        "username": "alice",
        "phone": "13800000001",
        "displayName": "Alice",
        "password": "sprig1234",
    }

    register_response = await auth_client.post("/api/v1/auth/register", json=register_payload)
    assert register_response.status_code == 200

    register_body = register_response.json()
    assert register_body["code"] == ErrorCode.SUCCESS
    user = register_body["data"]
    UUID(user["id"])
    assert user["username"] == "alice"
    assert user["phone"] == "13800000001"
    assert user["displayName"] == "Alice"
    assert user["avatarUrl"] is None
    assert user["status"] == "active"

    duplicate_response = await auth_client.post(
        "/api/v1/auth/register",
        json={
            **register_payload,
            "phone": "13800000002",
        },
    )
    assert duplicate_response.status_code == 409
    assert duplicate_response.json()["code"] == ErrorCode.RESOURCE_ALREADY_EXISTS

    access_tokens: list[str] = []
    for login_name in ("alice", "13800000001"):
        login_response = await auth_client.post(
            "/api/v1/auth/login",
            json={
                "username": login_name,
                "password": register_payload["password"],
            },
        )
        assert login_response.status_code == 200
        login_body = login_response.json()
        assert login_body["code"] == ErrorCode.SUCCESS
        assert login_body["data"]["accessToken"]
        assert login_body["data"]["user"]["id"] == user["id"]
        access_tokens.append(login_body["data"]["accessToken"])

    missing_token_response = await auth_client.get("/api/v1/auth/me")
    assert missing_token_response.status_code == 401
    assert missing_token_response.json()["code"] == ErrorCode.AUTH_TOKEN_INVALID

    # 第二次登录替换了 user_token.jti，第一次登录的旧 token 必须立即失效。
    old_token_response = await auth_client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {access_tokens[0]}"},
    )
    assert old_token_response.status_code == 401
    assert old_token_response.json()["code"] == ErrorCode.AUTH_SESSION_REVOKED

    current_token = access_tokens[1]
    me_response = await auth_client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {current_token}"},
    )
    assert me_response.status_code == 200
    assert me_response.json()["data"]["id"] == user["id"]

    update_response = await auth_client.patch(
        "/api/v1/user",
        headers={"Authorization": f"Bearer {current_token}"},
        json={"displayName": "Alice Updated"},
    )
    assert update_response.status_code == 200
    assert update_response.json()["data"]["displayName"] == "Alice Updated"

    wrong_password_response = await auth_client.post(
        "/api/v1/auth/login",
        json={
            "username": "alice",
            "password": "wrong-password",
        },
    )
    assert wrong_password_response.status_code == 401
    assert wrong_password_response.json()["code"] == ErrorCode.AUTH_INVALID_CREDENTIALS

    logout_response = await auth_client.post(
        "/api/v1/auth/logout",
        headers={"Authorization": f"Bearer {current_token}"},
    )
    assert logout_response.status_code == 200

    after_logout_response = await auth_client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {current_token}"},
    )
    assert after_logout_response.status_code == 401
    assert after_logout_response.json()["code"] == ErrorCode.AUTH_SESSION_REVOKED


def test_openapi_exposes_bearer_auth() -> None:
    """Swagger/OpenAPI 必须注册 BearerAuth，并且只给受保护接口加 security。"""
    schema = create_app().openapi()
    scheme = schema["components"]["securitySchemes"]["BearerAuth"]

    assert scheme["type"] == "http"
    assert scheme["scheme"] == "bearer"
    assert scheme["bearerFormat"] == "JWT"

    protected_operation = schema["paths"]["/api/v1/auth/me"]["get"]
    public_operation = schema["paths"]["/api/v1/auth/login"]["post"]

    assert protected_operation["security"] == [{"BearerAuth": []}]
    assert "security" not in public_operation


@pytest.mark.asyncio
async def test_register_accepts_username_or_phone_only(auth_client: AsyncClient) -> None:
    """注册应与前端一致，用户名和手机号至少提供一个即可。"""
    username_only = await auth_client.post(
        "/api/v1/auth/register",
        json={"username": "bob", "password": "sprig1234"},
    )
    assert username_only.status_code == 200
    username_user = username_only.json()["data"]
    assert username_user["username"] == "bob"
    assert username_user["phone"] is None
    assert username_user["displayName"] == "bob"

    phone_only = await auth_client.post(
        "/api/v1/auth/register",
        json={"phone": "13800000002", "password": "sprig1234"},
    )
    assert phone_only.status_code == 200
    phone_user = phone_only.json()["data"]
    assert phone_user["username"] is None
    assert phone_user["phone"] == "13800000002"
    assert phone_user["displayName"] == "13800000002"

    for identifier in ("bob", "13800000002"):
        login_response = await auth_client.post(
            "/api/v1/auth/login",
            json={"username": identifier, "password": "sprig1234"},
        )
        assert login_response.status_code == 200


@pytest.mark.asyncio
async def test_register_rejects_missing_identifier_or_short_password(
    auth_client: AsyncClient,
) -> None:
    """注册参数应与前端规则保持一致，不能没有登录标识或使用过短密码。"""
    missing_identifier = await auth_client.post(
        "/api/v1/auth/register",
        json={"displayName": "无标识用户", "password": "sprig1234"},
    )
    assert missing_identifier.status_code == 422

    short_password = await auth_client.post(
        "/api/v1/auth/register",
        json={"username": "short_password_user", "password": "1234567"},
    )
    assert short_password.status_code == 422
