"""会话业务逻辑。

这里负责会话查询、归属校验和会话级 AI 设置维护。
首条消息的原子创建与 LLM 流式调用由 ChatService 编排，避免服务之间职责混杂。
"""

from __future__ import annotations

from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError, ErrorCode
from app.models import ConversationAISettings, LlmConfigs, PersonaTemplate
from app.models.conversations import Conversations, ConversationStatus
from app.schemas.conversations import (
    AiSettingsOut,
    ConversationOut,
    ConversationPageOut,
    ConversationUpdate,
    ConversationUpdateAISettings,
)
from app.utils.date import utc_now


class ConversationsService:
    """当前用户的会话数据服务。"""

    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def get_count(self, user_id: UUID) -> int:
        """统计当前用户的正常会话数量，软删除会话不计入。"""
        result = await self.db.execute(
            select(func.count())
            .select_from(Conversations)
            .where(
                Conversations.user_id == user_id,
                Conversations.status == ConversationStatus.active.value,
                Conversations.deleted_at.is_(None),
            )
        )
        return int(result.scalar_one() or 0)

    async def list_conversations(
        self,
        page: int,
        size: int,
        user_id: UUID,
    ) -> ConversationPageOut:
        """按页码返回当前用户的正常会话。"""
        total = await self.get_count(user_id)
        offset = (page - 1) * size
        result = await self.db.execute(
            select(Conversations)
            .where(
                Conversations.user_id == user_id,
                Conversations.status == ConversationStatus.active.value,
                Conversations.deleted_at.is_(None),
            )
            .order_by(Conversations.created_at.desc())
            .limit(size)
            .offset(offset)
        )
        items = [ConversationOut.model_validate(item) for item in result.scalars().all()]
        return ConversationPageOut(total=total, list=items)

    async def update_conversation(
        self,
        conversation_id: UUID,
        user_id: UUID,
        payload: ConversationUpdate,
    ) -> ConversationOut:
        """更新当前用户指定会话的标题或当前 LLM 配置。"""
        # 先把“当前用户拥有且未删除的会话”查出来，后续不再重复查询同一条会话。
        conversation = await self.get_conversation_for_user(conversation_id, user_id)

        # exclude_unset 用于区分“没传字段”和“显式传了 null”，避免覆盖未修改的数据。
        data = payload.model_dump(exclude_unset=True)
        if not data:
            raise AppError(code=ErrorCode.INVALID_PARAM, message="没有需要更新的字段")

        if "title" in data:
            title = data["title"]
            # title 不允许显式清空；用户只能把标题修改成 1～100 个非空字符。
            if title is None or not title.strip():
                raise AppError(code=ErrorCode.INVALID_PARAM, message="会话标题不能为空")
            data["title"] = title.strip()

        if "llm_config_id" in data and data["llm_config_id"] is not None:
            config_id = data["llm_config_id"]
            # 只能切换为当前用户自己的、已启用的 LLM 配置，防止引用其他用户配置。
            config_exists = await self.db.scalar(
                select(LlmConfigs.id).where(
                    LlmConfigs.id == config_id,
                    LlmConfigs.user_id == user_id,
                    LlmConfigs.enabled.is_(True),
                )
            )
            if config_exists is None:
                raise AppError(code=ErrorCode.LLM_CONFIG_INVALID, message="所选 LLM 配置不可用")

        # 经过字段校验后再写入 ORM 对象，保证一次提交更新所有传入字段。
        for key, value in data.items():
            setattr(conversation, key, value)

        try:
            await self.db.commit()
            await self.db.refresh(conversation)
        except Exception:
            await self.db.rollback()
            raise
        return ConversationOut.model_validate(conversation)

    async def archive_conversation(self, conversation_id: UUID, user_id: UUID) -> None:
        """归档当前用户指定会话。

        归档状态和归档时间由服务层内部控制，不接受客户端通过 PATCH 修改。
        """
        # 归档和发送消息都会先锁同一条 conversation 行：
        # 1. 当前事务拿到锁后才能把 active 改成 archived；
        # 2. 并发的发送消息或删除请求会等待锁释放，再按最新状态重新判断能否继续；
        # 3. 锁在下面 commit 后立即释放，不会覆盖后续外部 LLM 调用。
        conversation = await self.get_conversation_for_user(
            conversation_id,
            user_id,
            for_update=True,
        )
        conversation.status = ConversationStatus.archived.value
        conversation.archived_at = utc_now()
        try:
            await self.db.commit()
        except Exception:
            await self.db.rollback()
            raise

    async def delete_conversation(self, conversation_id: UUID, user_id: UUID) -> None:
        """软删除当前用户指定会话。

        会话关联着消息、快照和人格设置，直接物理删除会破坏历史审计与快照展示，
        因此这里只更新 status 和 deleted_at；后续正常接口都会过滤已删除会话。
        """
        # 使用 SELECT ... FOR UPDATE 锁住当前会话行，避免“先查状态再修改”的并发竞争：
        # - 两个删除请求同时到达时，只有第一个能在 active 状态下提交；
        # - 第二个请求会等待第一个释放锁，随后因不再满足 active 条件而返回 404；
        # - 与发送消息并发时，删除和创建消息占位记录也会通过同一行锁串行执行。
        conversation = await self.get_conversation_for_user(
            conversation_id,
            user_id,
            for_update=True,
        )
        # 必须直接修改 ORM 字段，不能构造 ConversationUpdate 请求模型，删除不是普通编辑。
        conversation.status = ConversationStatus.deleted.value
        conversation.deleted_at = utc_now()
        try:
            await self.db.commit()
        except Exception:
            # 提交失败时回滚当前请求事务，避免会话状态停留在内存中修改但数据库未落盘。
            await self.db.rollback()
            raise

    async def get_conversation_for_user(
        self,
        conversation_id: UUID,
        user_id: UUID,
        *,
        for_update: bool = False,
    ) -> Conversations:
        """查询当前用户拥有的正常会话；软删除或不存在统一返回 404。

        for_update=True 时会给查询附加 SELECT ... FOR UPDATE，在 PostgreSQL 中锁定命中的
        conversation 行直到当前事务 commit/rollback。它用于“先校验状态、再修改状态”的写事务，
        普通只读查询保持 False，避免无意义地持有行锁。
        """
        query = select(Conversations).where(
            Conversations.id == conversation_id,
            Conversations.user_id == user_id,
            Conversations.status == ConversationStatus.active.value,
            Conversations.deleted_at.is_(None),
        )
        if for_update:
            # 生成 SQL: SELECT ... FROM conversations ... FOR UPDATE。
            # 行锁只锁命中的会话记录，不阻塞普通 MVCC 查询；其他 UPDATE/DELETE 或同样
            # 使用 FOR UPDATE 的事务需要等待当前事务提交，从而避免重复删除和状态覆盖。
            # SQLite 测试数据库不支持该语法，会忽略锁；生产 PostgreSQL 才会真正生效。
            query = query.with_for_update()
        conversation = await self.db.scalar(query)
        if conversation is None:
            raise AppError(code=ErrorCode.RESOURCE_NOT_FOUND, message="会话不存在")
        return conversation

    async def _get_conversation_ai_settings_entity(
        self,
        conversation_id: UUID,
    ) -> ConversationAISettings:
        """读取会话 AI 设置 ORM 对象，供当前 Service 内部更新使用。"""
        ai_settings = await self.db.scalar(
            select(ConversationAISettings).where(
                ConversationAISettings.conversation_id == conversation_id
            )
        )
        if ai_settings is None:
            raise AppError(code=ErrorCode.RESOURCE_NOT_FOUND, message="会话 AI 设置不存在")
        return ai_settings

    async def get_conversation_ai_settings(
        self,
        conversation_id: UUID,
        user_id: UUID,
    ) -> AiSettingsOut:
        """获取当前用户指定会话的 AI 设置。"""
        await self.get_conversation_for_user(conversation_id, user_id)
        ai_settings = await self._get_conversation_ai_settings_entity(conversation_id)
        return AiSettingsOut.model_validate(ai_settings)

    async def update_conversation_ai_settings(
        self,
        conversation_id: UUID,
        user_id: UUID,
        payload: ConversationUpdateAISettings,
    ) -> AiSettingsOut:
        """更新当前用户指定会话的 AI 人格设置。"""
        await self.get_conversation_for_user(conversation_id, user_id)
        data = payload.model_dump(exclude_unset=True)
        if not data:
            raise AppError(code=ErrorCode.INVALID_PARAM, message="没有需要更新的字段")

        ai_settings = await self._get_conversation_ai_settings_entity(conversation_id)

        # 只切换模板但没有显式提供 personaPrompt 时，复制新模板的人格提示词。
        if "persona_key" in data and "persona_prompt" not in data:
            template = await self.db.scalar(
                select(PersonaTemplate).where(PersonaTemplate.key == data["persona_key"])
            )
            if template is None:
                raise AppError(code=ErrorCode.RESOURCE_NOT_FOUND, message="性格模板不存在")
            data["persona_prompt"] = template.persona_prompt

        for key, value in data.items():
            setattr(ai_settings, key, value)

        try:
            await self.db.commit()
            await self.db.refresh(ai_settings)
        except IntegrityError as exc:
            await self.db.rollback()
            raise AppError(
                code=ErrorCode.OPERATION_FAILED,
                message="更新会话 AI 设置失败",
            ) from exc
        except Exception:
            await self.db.rollback()
            raise
        return AiSettingsOut.model_validate(ai_settings)

    async def reset_conversation_ai_settings(
        self,
        conversation_id: UUID,
        user_id: UUID,
    ) -> AiSettingsOut:
        """恢复当前会话的默认人格设置。"""
        await self.get_conversation_for_user(conversation_id, user_id)
        ai_settings = await self._get_conversation_ai_settings_entity(conversation_id)

        default_template = await self.db.scalar(
            select(PersonaTemplate).where(
                PersonaTemplate.is_builtin.is_(True),
                PersonaTemplate.is_default.is_(True),
            )
        )
        if default_template is None:
            raise AppError(code=ErrorCode.RESOURCE_NOT_FOUND, message="系统默认性格模板不存在")

        ai_settings.persona_key = default_template.key
        ai_settings.persona_prompt = default_template.persona_prompt
        ai_settings.ai_name = "小语"
        ai_settings.user_alias = "你"
        try:
            await self.db.commit()
            await self.db.refresh(ai_settings)
        except Exception:
            await self.db.rollback()
            raise
        return AiSettingsOut.model_validate(ai_settings)
