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
        "display_name": "Alice",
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
    assert user["display_name"] == "Alice"
    assert user["avatar_url"] is None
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
        assert login_body["data"]["access_token"]
        assert login_body["data"]["user"]["id"] == user["id"]

    wrong_password_response = await auth_client.post(
        "/api/v1/auth/login",
        json={
            "username": "alice",
            "password": "wrong-password",
        },
    )
    assert wrong_password_response.status_code == 401
    assert wrong_password_response.json()["code"] == ErrorCode.AUTH_INVALID_CREDENTIALS
