"""从数据库模型到 HTTP 接口的集成测试。

测试使用 SQLite 内存库，不依赖本地 PostgreSQL；重点验证 ORM、Service、
Pydantic Schema、FastAPI Router 和统一响应/异常处理能够串通。
"""

from collections.abc import AsyncIterator

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool

from app.core.errors import ErrorCode
from app.db.base import Base
from app.db.session import get_db_session
from app.main import create_app
from app.models import DemoNoteModel  # noqa: F401


@pytest.fixture
async def demo_client() -> AsyncIterator[AsyncClient]:
    """为每个测试创建独立的内存数据库，并替换真实 Session 依赖。"""
    engine = create_async_engine(
        "sqlite+aiosqlite:///:memory:",
        poolclass=StaticPool,
    )
    async with engine.begin() as connection:
        # Base.metadata 包含 DemoNoteModel，因此这里可直接创建 demo_notes 表。
        await connection.run_sync(Base.metadata.create_all)

    session_factory = async_sessionmaker(engine, expire_on_commit=False)

    async def override_get_db_session() -> AsyncIterator[AsyncSession]:
        async with session_factory() as session:
            yield session

    test_app = create_app()
    # 只替换数据库 Session，Service 和 Router 仍使用真实实现。
    test_app.dependency_overrides[get_db_session] = override_get_db_session
    transport = ASGITransport(app=test_app)

    async with AsyncClient(transport=transport, base_url="http://test") as client:
        yield client

    await engine.dispose()


@pytest.mark.asyncio
async def test_demo_note_crud_flow(demo_client: AsyncClient) -> None:
    """覆盖创建、列表、详情、更新、删除和 404 的完整链路。"""
    create_response = await demo_client.post(
        "/api/v1/demo/notes",
        json={
            "title": "  第一条示例  ",
            "content": "从 ORM 模型、Service 到 FastAPI Router。",
            "is_published": False,
        },
    )

    assert create_response.status_code == 201
    create_body = create_response.json()
    assert set(create_body) == {"code", "message", "data"}
    assert create_body["code"] == ErrorCode.SUCCESS
    # 标题首尾空格应由 Service 统一规范化。
    assert create_body["data"]["title"] == "第一条示例"
    note_id = create_body["data"]["id"]

    duplicate_response = await demo_client.post(
        "/api/v1/demo/notes",
        json={"title": "第一条示例", "content": "重复标题"},
    )
    assert duplicate_response.status_code == 409
    duplicate_body = duplicate_response.json()
    assert duplicate_body["code"] == ErrorCode.RESOURCE_ALREADY_EXISTS
    assert duplicate_body["message"] == "同名示例记录已存在"
    assert duplicate_body["data"] is None

    list_response = await demo_client.get("/api/v1/demo/notes")
    assert list_response.status_code == 200
    list_body = list_response.json()
    assert list_body["code"] == ErrorCode.SUCCESS
    assert list_body["data"]["next_cursor"] is None
    assert [item["id"] for item in list_body["data"]["items"]] == [note_id]

    detail_response = await demo_client.get(f"/api/v1/demo/notes/{note_id}")
    assert detail_response.status_code == 200
    assert detail_response.json()["data"]["content"].startswith("从 ORM 模型")

    update_response = await demo_client.patch(
        f"/api/v1/demo/notes/{note_id}",
        json={
            "title": "更新后的标题",
            "is_published": True,
        },
    )
    assert update_response.status_code == 200
    update_body = update_response.json()
    assert update_body["data"]["title"] == "更新后的标题"
    assert update_body["data"]["is_published"] is True

    delete_response = await demo_client.delete(f"/api/v1/demo/notes/{note_id}")
    assert delete_response.status_code == 200
    assert delete_response.json() == {"code": 0, "message": "success", "data": None}

    missing_response = await demo_client.get(f"/api/v1/demo/notes/{note_id}")
    assert missing_response.status_code == 404
    missing_body = missing_response.json()
    assert set(missing_body) == {"code", "message", "data"}
    assert missing_body["code"] == ErrorCode.RESOURCE_NOT_FOUND
    assert missing_body["data"] is None


@pytest.mark.asyncio
async def test_demo_note_validation_uses_standard_error(demo_client: AsyncClient) -> None:
    """确认 Pydantic 校验错误同样使用统一异常响应。"""
    invalid_create = await demo_client.post(
        "/api/v1/demo/notes",
        json={"title": ""},
    )
    assert invalid_create.status_code == 422
    invalid_body = invalid_create.json()
    assert set(invalid_body) == {"code", "message", "data"}
    assert invalid_body["code"] == ErrorCode.VALIDATION_ERROR
    assert isinstance(invalid_body["data"], list)

    created = await demo_client.post(
        "/api/v1/demo/notes",
        json={"title": "用于验证空更新"},
    )
    note_id = created.json()["data"]["id"]

    empty_update = await demo_client.patch(
        f"/api/v1/demo/notes/{note_id}",
        json={},
    )
    assert empty_update.status_code == 422
    assert empty_update.json()["code"] == ErrorCode.VALIDATION_ERROR
