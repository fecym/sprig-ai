"""性格模板种子与业务服务测试。"""

from collections.abc import AsyncIterator

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool

from app.core.errors import AppError, ErrorCode
from app.db.base import Base
from app.models import ConversationAISettings, Conversations, PersonaTemplate, User
from app.schemas.persona_templates import (
    PersonaTemplateCreateRequest,
    PersonaTemplateUpdateRequest,
)
from app.services.persona_templates_seed import (
    BUILTIN_PERSONA_TEMPLATES,
    seed_builtin_persona_templates,
)
from app.services.persona_templates_service import PersonaTemplatesService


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


@pytest.mark.asyncio
async def test_seed_builtin_persona_templates_is_idempotent(session: AsyncSession) -> None:
    await seed_builtin_persona_templates(session)
    await seed_builtin_persona_templates(session)

    result = await session.execute(
        select(PersonaTemplate).where(PersonaTemplate.is_builtin.is_(True))
    )
    templates = list(result.scalars().all())
    assert len(templates) == len(BUILTIN_PERSONA_TEMPLATES) == 8
    assert {item.key for item in templates} == {item.key for item in BUILTIN_PERSONA_TEMPLATES}
    assert [item.key for item in templates if item.is_default] == ["gentle_sister"]
    assert all(item.user_id is None for item in templates)
    # 八套模板必须给出不同的可执行表达规则，避免模型最终都退回同一种助手腔。
    assert len({item.persona_prompt for item in templates}) == 8
    assert all("【说话方式】" in item.persona_prompt for item in templates)
    assert all("【语气参考" in item.persona_prompt for item in templates)
    mature = next(item for item in templates if item.key == "mature_charm")
    assert "不进行色情、性交易或露骨性暗示" in mature.persona_prompt


@pytest.mark.asyncio
async def test_custom_persona_crud_and_builtin_protection(session: AsyncSession) -> None:
    await seed_builtin_persona_templates(session)
    user = User(username="persona_user", password_hash="hashed", status="active")
    session.add(user)
    await session.commit()
    await session.refresh(user)

    service = PersonaTemplatesService(session)
    templates = await service.list_persona_templates(user.id)
    assert len(templates) == 8
    default_template = await service.get_default_persona_template()
    assert default_template is not None and default_template.key == "gentle_sister"

    custom = await service.create_persona_template(
        PersonaTemplateCreateRequest(
            name="我的清冷型",
            description="测试自定义模板",
            highlights=["冷静", "简洁"],
            persona_prompt="你是一位女性，表达冷静简洁。",
        ),
        user.id,
    )
    assert custom.key.startswith("custom_")
    assert custom.user_id == user.id
    assert custom.is_builtin is False
    assert custom.is_default is False
    assert await service.list_persona_templates(user.id)

    with pytest.raises(AppError) as duplicate:
        await service.create_persona_template(
            PersonaTemplateCreateRequest(
                name="我的清冷型",
                persona_prompt="重复名称",
            ),
            user.id,
        )
    assert duplicate.value.code == ErrorCode.RESOURCE_ALREADY_EXISTS

    with pytest.raises(AppError) as builtin_update:
        await service.update_persona_template(
            default_template.id,
            PersonaTemplateUpdateRequest(persona_prompt="不能修改"),
            user.id,
        )
    assert builtin_update.value.code == ErrorCode.OPERATION_NOT_ALLOWED

    updated = await service.update_persona_template(
        custom.id,
        PersonaTemplateUpdateRequest(
            persona_prompt="你是一位女性，表达冷静、简洁、克制。",
            highlights=["冷静", "克制"],
        ),
        user.id,
    )
    assert updated.persona_prompt.endswith("克制。")
    assert updated.highlights == ["冷静", "克制"]

    conversation = Conversations(user_id=user.id, title="测试会话")
    session.add(conversation)
    await session.commit()
    await session.refresh(conversation)
    settings = ConversationAISettings(
        conversation_id=conversation.id,
        persona_key=custom.key,
        persona_prompt=custom.persona_prompt,
    )
    session.add(settings)
    await session.commit()

    with pytest.raises(AppError) as in_use:
        await service.delete_persona_template(custom.id, user.id)
    assert in_use.value.code == ErrorCode.RESOURCE_IN_USE

    await session.delete(settings)
    await session.commit()
    await service.delete_persona_template(custom.id, user.id)
    assert await session.get(PersonaTemplate, custom.id) is None

    with pytest.raises(AppError) as builtin_delete:
        await service.delete_persona_template(default_template.id, user.id)
    assert builtin_delete.value.code == ErrorCode.OPERATION_NOT_ALLOWED


@pytest.mark.asyncio
async def test_user_cannot_access_another_users_template(session: AsyncSession) -> None:
    await seed_builtin_persona_templates(session)
    owner = User(username="owner", password_hash="hash", status="active")
    other = User(username="other", password_hash="hash", status="active")
    session.add_all([owner, other])
    await session.commit()
    await session.refresh(owner)
    await session.refresh(other)

    service = PersonaTemplatesService(session)
    custom = await service.create_persona_template(
        PersonaTemplateCreateRequest(name="私有模板", persona_prompt="私有性格"),
        owner.id,
    )

    with pytest.raises(AppError) as exc_info:
        await service.get_persona_template(custom.id, other.id)
    assert exc_info.value.code == ErrorCode.RESOURCE_NOT_FOUND
