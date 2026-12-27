"""聊天首条消息事务和 LLM 流式回复测试。"""

from collections.abc import AsyncIterator
from typing import cast

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool

from app.core.errors import AppError, ErrorCode
from app.db.base import Base
from app.llm.client import LLMClient
from app.llm.types import (
    LLMCompleted,
    LLMRequest,
    LLMStreamEvent,
    LLMTextDelta,
    LLMUsage,
)
from app.models import (
    ConversationAISettings,
    Conversations,
    LlmConfigs,
    Message,
    MessageSnapshot,
    User,
)
from app.schemas.chat import ChatMessageRequest, ChatStreamRequest
from app.services.chat_service import ChatService
from app.services.conversations_service import ConversationsService
from app.services.llm_configs_service import LlmConfigsService
from app.services.persona_templates_seed import seed_builtin_persona_templates
from app.services.persona_templates_service import PersonaTemplatesService
from app.utils.conversation_title import derive_conversation_title


class FakeLLMClient:
    """不访问网络的 LLM 客户端，返回固定的文本、用量和完成事件。"""

    def __init__(self) -> None:
        self.requests: list[LLMRequest] = []

    def stream(self, request: LLMRequest) -> AsyncIterator[LLMStreamEvent]:
        self.requests.append(request)

        async def events() -> AsyncIterator[LLMStreamEvent]:
            yield LLMTextDelta(text="可以把它定位成**可定制的个人 AI 伙伴**。")
            yield LLMUsage(input_tokens=10, output_tokens=5)
            yield LLMCompleted(finish_reason="stop")

        return events()


@pytest.fixture
async def session() -> AsyncIterator[AsyncSession]:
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


async def _create_user_and_config(session: AsyncSession) -> tuple[User, LlmConfigs]:
    await seed_builtin_persona_templates(session)
    user = User(username="chat_user", password_hash="hashed", status="active")
    session.add(user)
    await session.commit()
    await session.refresh(user)

    config = LlmConfigs(
        user_id=user.id,
        name="测试模型",
        protocol="chat_completions",
        base_url="https://api.example.com/v1",
        api_key_ciphertext="encrypted",
        api_key_last4="1234",
        model="test-model",
        default_params={
            "temperature": 0.7,
            "max_tokens": 1024,
            "top_p": None,
            "timeout_seconds": 30,
        },
        max_context_tokens=32_000,
        is_default=True,
        enabled=True,
    )
    session.add(config)
    await session.commit()
    await session.refresh(config)
    return user, config


def _build_service(session: AsyncSession, fake_client: FakeLLMClient) -> ChatService:
    conversations_service = ConversationsService(session)
    return ChatService(
        db=session,
        llm_configs_service=LlmConfigsService(session),
        persona_templates_service=PersonaTemplatesService(session),
        conversations_service=conversations_service,
        llm_client_factory=lambda _: cast(LLMClient, fake_client),
    )


@pytest.mark.asyncio
async def test_new_chat_creates_all_records_and_streams_reply(session: AsyncSession) -> None:
    """首条消息应原子创建会话、配置、两条消息和快照，并在完成后写入自动标题。"""
    user, config = await _create_user_and_config(session)
    fake_client = FakeLLMClient()
    service = _build_service(session, fake_client)

    context = await service.prepare_new_chat(
        user.id,
        ChatStreamRequest(content="帮我定位一个 AI 产品", client_message_id="client-1"),
    )

    assert context.conversation.title is None
    assert context.conversation.llm_config_id == config.id
    assert context.settings.persona_key == "gentle_sister"
    assert context.user_message.role == "user"
    assert context.user_message.status == "completed"
    assert context.assistant_message.role == "assistant"
    assert context.assistant_message.status == "pending"
    assert context.assistant_message.reply_to_id == context.user_message.id
    assert context.snapshot.message_id == context.assistant_message.id
    assert context.user_message.seq == 1
    assert context.assistant_message.seq == 2

    events = [event async for event in service.stream_reply(context)]
    system_prompt = fake_client.requests[0].system_prompt
    assert system_prompt is not None
    assert "【说话方式】" in system_prompt
    assert "【人格执行要求】" in system_prompt
    assert "小语" in system_prompt
    assert [event.event for event in events] == [
        "message.started",
        "message.delta",
        "message.usage",
        "message.completed",
    ]
    started_data = events[0].data
    assert started_data["conversation"]["title"] is None
    completed_message = events[-1].data["message"]
    assert completed_message["status"] == "completed"
    assert completed_message["metadata"]["usage"]["totalTokens"] == 15

    saved_conversation = await session.get(Conversations, context.conversation.id)
    assert saved_conversation is not None
    assert saved_conversation.title == "可以把它定位成可定制的个人 AI 伙伴"

    messages = list(
        (
            await session.execute(
                select(Message)
                .where(Message.conversation_id == context.conversation.id)
                .order_by(Message.seq.asc())
            )
        ).scalars()
    )
    assert len(messages) == 2
    assert [item.seq for item in messages] == [1, 2]

    snapshot = await session.scalar(
        select(MessageSnapshot).where(MessageSnapshot.message_id == context.assistant_message.id)
    )
    assert snapshot is not None
    assert snapshot.total_tokens == 15
    assert snapshot.finish_reason == "stop"


@pytest.mark.asyncio
async def test_existing_chat_reuses_stream_flow(session: AsyncSession) -> None:
    """已有会话发送消息时应分配下一个 seq，并复用相同的流式回复流程。"""
    user, _ = await _create_user_and_config(session)
    fake_client = FakeLLMClient()
    service = _build_service(session, fake_client)

    first_context = await service.prepare_new_chat(
        user.id,
        ChatStreamRequest(content="第一轮消息", client_message_id="client-1"),
    )
    _ = [event async for event in service.stream_reply(first_context)]

    second_context = await service.prepare_existing_chat(
        user.id,
        first_context.conversation.id,
        ChatMessageRequest(content="第二轮消息", client_message_id="client-2"),
    )

    assert second_context.user_message.seq == 3
    assert second_context.assistant_message.seq == 4
    assert second_context.assistant_message.reply_to_id == second_context.user_message.id

    events = [event async for event in service.stream_reply(second_context)]
    assert events[-1].event == "message.completed"
    assert len(fake_client.requests) == 2
    assert len(fake_client.requests[1].messages) == 3
    assert [message.content for message in fake_client.requests[1].messages] == [
        "第一轮消息",
        "可以把它定位成**可定制的个人 AI 伙伴**。",
        "第二轮消息",
    ]


@pytest.mark.asyncio
async def test_new_chat_rejects_foreign_llm_config(session: AsyncSession) -> None:
    """显式传入的模型配置必须属于当前用户。"""
    user, _ = await _create_user_and_config(session)
    other_user = User(username="other_user", password_hash="hashed", status="active")
    session.add(other_user)
    await session.commit()
    await session.refresh(other_user)

    foreign_config = LlmConfigs(
        user_id=other_user.id,
        name="别人的模型",
        protocol="chat_completions",
        base_url="https://api.example.com/v1",
        api_key_ciphertext="encrypted",
        api_key_last4="5678",
        model="other-model",
        default_params={
            "temperature": 0.7,
            "max_tokens": 1024,
            "top_p": None,
            "timeout_seconds": 30,
        },
        max_context_tokens=32_000,
        is_default=True,
        enabled=True,
    )
    session.add(foreign_config)
    await session.commit()
    await session.refresh(foreign_config)

    service = _build_service(session, FakeLLMClient())
    with pytest.raises(AppError) as exc_info:
        await service.prepare_new_chat(
            user.id,
            ChatStreamRequest(
                content="不能使用别人的模型",
                client_message_id="client-foreign",
                llm_config_id=foreign_config.id,
            ),
        )

    assert exc_info.value.code == ErrorCode.LLM_CONFIG_INVALID
    count = await session.scalar(select(Conversations.id).limit(1))
    assert count is None


def test_derive_conversation_title_prefers_heading_and_skips_opening() -> None:
    """标题提取优先 Markdown 标题，并跳过礼貌开场白。"""
    assert derive_conversation_title("## 核心定位\n\n完整说明") == "核心定位"
    assert (
        derive_conversation_title("林晓，我们先不着急。\n\n可以把它定位成可定制的个人 AI 伙伴。")
        == "可以把它定位成可定制的个人 AI 伙伴"
    )
    assert derive_conversation_title("```python\nprint('只有代码')\n```") is None


@pytest.mark.asyncio
async def test_history_messages_uses_message_out_and_correct_cursor(session: AsyncSession) -> None:
    """历史消息列表应使用 MessageOut 校验单条消息，并按游标向前翻页。"""
    from app.services.messages_service import MessagesService

    user, _ = await _create_user_and_config(session)
    service = _build_service(session, FakeLLMClient())
    context = await service.prepare_new_chat(
        user.id,
        ChatStreamRequest(content="第一轮消息", client_message_id="client-history-1"),
    )
    _ = [event async for event in service.stream_reply(context)]

    # 模拟模型因输出上限截断：历史接口仍必须把快照里的 finishReason/usage 带回前端。
    snapshot = await session.scalar(
        select(MessageSnapshot).where(MessageSnapshot.message_id == context.assistant_message.id)
    )
    assert snapshot is not None
    snapshot.finish_reason = "length"
    await session.commit()

    messages_service = MessagesService(session)
    first_page = await messages_service.get_history_messages(
        context.conversation.id,
        user.id,
        limit=1,
        cursor=None,
    )

    assert len(first_page.items) == 1
    assistant_message = first_page.items[0]
    assert assistant_message.role == "assistant"
    assert assistant_message.metadata.finish_reason == "length"
    assert assistant_message.metadata.usage is not None
    assert assistant_message.metadata.usage.total_tokens == 15
    assert first_page.has_more is True
    assert first_page.next_cursor == first_page.items[0].id

    second_page = await messages_service.get_history_messages(
        context.conversation.id,
        user.id,
        limit=1,
        cursor=first_page.next_cursor,
    )

    assert len(second_page.items) == 1
    assert second_page.items[0].role == "user"
    assert second_page.has_more is False
    assert second_page.next_cursor is None


@pytest.mark.asyncio
async def test_snapshot_list_uses_page_size_and_joins_conversation_info(
    session: AsyncSession,
) -> None:
    """快照列表按 page/size 返回，并补充会话和消息展示信息。"""
    from app.services.snapshot_service import SnapshotService

    user, _ = await _create_user_and_config(session)
    service = _build_service(session, FakeLLMClient())
    context = await service.prepare_new_chat(
        user.id,
        ChatStreamRequest(content="快照分页测试", client_message_id="client-snapshot-1"),
    )
    _ = [event async for event in service.stream_reply(context)]

    snapshot_service = SnapshotService(session)
    page = await snapshot_service.get_message_snapshots(page=1, size=10, user_id=user.id)

    assert page.total == 1
    assert len(page.list) == 1
    item = page.list[0]
    assert item.conversation_id == context.conversation.id
    assert item.conversation_title == "可以把它定位成可定制的个人 AI 伙伴"
    assert item.message_preview.startswith("可以把它定位成")
    assert item.message_status == "completed"
    assert item.message_id == context.assistant_message.id

    # 快照详情按全局唯一的助手消息 ID 定位，不需要再传会话 ID。
    detail = await snapshot_service.get_snapshot_detail(
        context.assistant_message.id,
        user.id,
    )
    assert detail.id == item.id

    # 即使知道 message_id，其他用户也不能读取该快照；服务层必须通过消息所属会话校验归属。
    other_user = User(username="snapshot_other", password_hash="hashed", status="active")
    session.add(other_user)
    await session.commit()
    await session.refresh(other_user)
    with pytest.raises(AppError) as exc_info:
        await snapshot_service.get_snapshot_detail(
            context.assistant_message.id,
            other_user.id,
        )
    assert exc_info.value.code == ErrorCode.RESOURCE_NOT_FOUND


@pytest.mark.asyncio
async def test_existing_chat_trims_history_by_context_budget(session: AsyncSession) -> None:
    """历史超出 max_context_tokens 时应丢弃最早完整轮次，只保留最近上下文。"""
    user, config = await _create_user_and_config(session)
    config.max_context_tokens = 600
    config.default_params = {**config.default_params, "max_tokens": 100}
    await session.commit()

    conversation = Conversations(
        user_id=user.id,
        title="上下文裁剪",
        llm_config_id=config.id,
        status="active",
    )
    session.add(conversation)
    await session.flush()
    session.add(
        ConversationAISettings(
            conversation_id=conversation.id,
            persona_key="gentle_sister",
            persona_prompt="你是一位简洁、可靠的女性助手。",
            ai_name="小语",
            user_alias="你",
        )
    )

    history_rows = [
        Message(
            conversation_id=conversation.id,
            seq=1,
            role="user",
            content="旧" * 1000,
            status="completed",
        ),
        Message(
            conversation_id=conversation.id,
            seq=2,
            role="assistant",
            content="答" * 1000,
            status="completed",
        ),
        Message(
            conversation_id=conversation.id,
            seq=3,
            role="user",
            content="新问题",
            status="completed",
        ),
        Message(
            conversation_id=conversation.id,
            seq=4,
            role="assistant",
            content="新回答",
            status="completed",
        ),
    ]
    session.add_all(history_rows)
    await session.commit()

    service = _build_service(session, FakeLLMClient())
    context = await service.prepare_existing_chat(
        user.id,
        conversation.id,
        ChatMessageRequest(content="当前问题", client_message_id="client-context-trim"),
    )

    assert [message.content for message in context.llm_request.messages] == [
        "新问题",
        "新回答",
        "当前问题",
    ]


@pytest.mark.asyncio
async def test_new_chat_rejects_message_exceeding_context_budget(session: AsyncSession) -> None:
    """系统提示词、输出预留和当前消息本身超限时，不创建会话并返回 CONTEXT_TOO_LONG。"""
    user, config = await _create_user_and_config(session)
    config.max_context_tokens = 200
    config.default_params = {**config.default_params, "max_tokens": 100}
    await session.commit()

    service = _build_service(session, FakeLLMClient())
    with pytest.raises(AppError) as exc_info:
        await service.prepare_new_chat(
            user.id,
            ChatStreamRequest(
                content="长" * 1000,
                client_message_id="client-context-too-long",
            ),
        )

    assert exc_info.value.code == ErrorCode.CONTEXT_TOO_LONG
    assert await session.scalar(select(Conversations.id).limit(1)) is None
