"""会话更新和软删除服务测试。"""

from collections.abc import AsyncIterator
from datetime import timedelta
from uuid import uuid4

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool

from app.core.errors import AppError, ErrorCode
from app.db.base import Base
from app.models import Conversations, LlmConfigs, Message, User
from app.schemas.conversations import ConversationUpdate
from app.services.conversations_service import ConversationsService
from app.utils.date import utc_now


@pytest.fixture
async def session() -> AsyncIterator[AsyncSession]:
    """为每个测试创建独立的 SQLite 内存数据库。"""
    engine = create_async_engine(
        "sqlite+aiosqlite:///:memory:",
        poolclass=StaticPool,
    )
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)

    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with factory() as db:
        yield db

    await engine.dispose()


@pytest.mark.asyncio
async def test_delete_conversation_soft_deletes_without_requiring_title(
    session: AsyncSession,
) -> None:
    """删除会话不应该依赖 ConversationUpdate，也不应该要求客户端提供标题。"""
    user = User(username="delete_owner", password_hash="hashed", status="active")
    session.add(user)
    await session.flush()

    conversation = Conversations(
        user_id=user.id,
        title="待删除会话",
        status="active",
        deleted_at=None,
    )
    session.add(conversation)
    await session.commit()
    await session.refresh(conversation)

    service = ConversationsService(session)
    result = await service.delete_conversation(conversation.id, user.id)

    # 删除接口没有业务返回值，统一响应中的 data 应为 null。
    assert result is None
    await session.refresh(conversation)
    assert conversation.status == "deleted"
    assert conversation.deleted_at is not None

    # 软删除后的会话不能再出现在正常列表，也不能重复删除。
    assert await service.get_count(user.id) == 0
    with pytest.raises(AppError) as exc_info:
        await service.delete_conversation(conversation.id, user.id)
    assert exc_info.value.code == ErrorCode.RESOURCE_NOT_FOUND


@pytest.mark.asyncio
async def test_update_conversation_accepts_title_or_llm_config_independently(
    session: AsyncSession,
) -> None:
    """PATCH 更新模型时不需要同时提交 title，切换模型仍要校验配置归属和启用状态。"""
    user = User(username="update_owner", password_hash="hashed", status="active")
    session.add(user)
    await session.flush()

    config = LlmConfigs(
        user_id=user.id,
        name="测试模型",
        protocol="chat_completions",
        base_url="https://api.example.com/v1",
        api_key_ciphertext="encrypted",
        api_key_last4="1234",
        model="test-model",
        default_params={"temperature": 0.7},
        max_context_tokens=32_000,
        is_default=False,
        enabled=True,
    )
    conversation = Conversations(user_id=user.id, title="旧标题", status="active")
    session.add_all([config, conversation])
    await session.commit()
    await session.refresh(config)
    await session.refresh(conversation)

    service = ConversationsService(session)

    # 只传标题时可以正常改名，并去掉首尾空白。
    renamed = await service.update_conversation(
        conversation.id,
        user.id,
        ConversationUpdate(title="  新标题  "),
    )
    assert renamed.title == "新标题"

    # 只传 llmConfigId 时不再被 title 必填校验阻断。
    switched = await service.update_conversation(
        conversation.id,
        user.id,
        ConversationUpdate(llm_config_id=config.id),
    )
    assert switched.llm_config_id == config.id
    assert switched.llm_config_name == "测试模型"

    # 显式传 null 表示清空当前模型，之后不允许继续发送消息。
    cleared = await service.update_conversation(
        conversation.id,
        user.id,
        ConversationUpdate(llm_config_id=None),
    )
    assert cleared.llm_config_id is None

    # 其他用户或不存在的配置不能绑定到当前会话。
    with pytest.raises(AppError) as exc_info:
        await service.update_conversation(
            conversation.id,
            user.id,
            ConversationUpdate(llm_config_id=uuid4()),
        )
    assert exc_info.value.code == ErrorCode.LLM_CONFIG_INVALID


@pytest.mark.asyncio
async def test_list_conversations_sorts_by_activity_and_enriches_display_fields(
    session: AsyncSession,
) -> None:
    """会话列表应按最近活跃时间排序，并返回模型名称和最后消息摘要。"""
    now = utc_now()
    user = User(username="list_owner", password_hash="hashed", status="active")
    session.add(user)
    await session.flush()

    config = LlmConfigs(
        user_id=user.id,
        name="侧栏模型",
        protocol="chat_completions",
        base_url="https://api.example.com/v1",
        api_key_ciphertext="encrypted",
        api_key_last4="1234",
        model="test-model",
        default_params={"temperature": 0.7, "max_tokens": 1024},
        max_context_tokens=32_000,
        is_default=True,
        enabled=True,
    )
    # 先 flush 让 UUID 默认值生成，再让会话引用配置 ID。
    session.add(config)
    await session.flush()

    # 较早创建的会话反而最后活跃，用它验证排序不是按 created_at。
    older_created = Conversations(
        user_id=user.id,
        title="最近活跃",
        llm_config_id=config.id,
        status="active",
        last_message_at=now,
        created_at=now - timedelta(days=2),
    )
    newer_created = Conversations(
        user_id=user.id,
        title="较早活跃",
        llm_config_id=config.id,
        status="active",
        last_message_at=now - timedelta(hours=1),
        created_at=now,
    )
    session.add_all([older_created, newer_created])
    await session.flush()

    session.add_all(
        [
            Message(
                conversation_id=older_created.id,
                seq=1,
                role="assistant",
                content="最近一条回复",
                status="completed",
            ),
            Message(
                conversation_id=newer_created.id,
                seq=1,
                role="assistant",
                content="较早一条回复",
                status="completed",
            ),
        ]
    )
    await session.commit()

    page = await ConversationsService(session).list_conversations(1, 10, user.id)

    assert page.total == 2
    assert [item.title for item in page.list] == ["最近活跃", "较早活跃"]
    assert page.list[0].llm_config_name == "侧栏模型"
    assert page.list[0].last_message_preview == "最近一条回复"
    assert page.list[1].last_message_preview == "较早一条回复"
