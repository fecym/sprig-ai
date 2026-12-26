"""聊天流式回复的业务编排。

本模块负责把“创建/更新消息记录”和“调用 LLM 并流式返回”串起来：
- 会话、人格配置、用户消息、助手占位消息和快照在一个短事务内创建；
- 事务提交后才调用 LLM，避免网络请求占用数据库连接和锁；
- LLM 流结束后再用短事务更新消息、快照和自动标题。
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import AsyncIterator, Callable
from dataclasses import dataclass
from typing import Any
from uuid import UUID

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError, ErrorCode
from app.llm.client import LLMClient
from app.llm.types import (
    LLMCompleted,
    LLMMessage,
    LLMRequest,
    LLMTextDelta,
    LLMUsage,
)
from app.models import (
    ConversationAISettings,
    Conversations,
    LlmConfigs,
    Message,
    MessageRole,
    MessageSnapshot,
    MessageStatus,
    PersonaTemplate,
)
from app.models.conversations import ConversationStatus
from app.schemas.chat import ChatMessageRequest, ChatStreamRequest
from app.schemas.conversations import ConversationOut
from app.schemas.messages import MessageMetadataOut, MessageOut, MessageUsageOut
from app.services.conversations_service import ConversationsService
from app.services.llm_configs_service import LlmConfigsService
from app.services.llm_runtime_config import create_llm_client
from app.services.persona_templates_service import PersonaTemplatesService
from app.utils.conversation_title import derive_conversation_title
from app.utils.date import utc_now

logger = logging.getLogger(__name__)

LLMClientFactory = Callable[[LlmConfigs], LLMClient]


@dataclass(frozen=True, slots=True)
class ChatStreamEvent:
    """聊天 SSE 领域事件；API 层负责把它编码成 SSE 文本。"""

    event: str
    data: dict[str, Any]


@dataclass(slots=True)
class ChatStreamContext:
    """一次回复生成所需的上下文，包含已提交的数据库对象和 LLM 调用参数。"""

    conversation: Conversations
    settings: ConversationAISettings
    user_message: Message
    assistant_message: Message
    snapshot: MessageSnapshot
    llm_config: LlmConfigs
    llm_client: LLMClient
    llm_request: LLMRequest


class ChatService:
    """聊天首条消息和后续消息的生成编排。"""

    def __init__(
        self,
        db: AsyncSession,
        llm_configs_service: LlmConfigsService,
        persona_templates_service: PersonaTemplatesService,
        conversations_service: ConversationsService,
        llm_client_factory: LLMClientFactory = create_llm_client,
    ) -> None:
        self.db = db
        self.llm_configs_service = llm_configs_service
        self.persona_templates_service = persona_templates_service
        self.conversations_service = conversations_service
        self.llm_client_factory = llm_client_factory

    async def prepare_new_chat(
        self,
        user_id: UUID,
        payload: ChatStreamRequest,
    ) -> ChatStreamContext:
        """校验首条消息并在短事务中创建会话、配置、消息和快照。"""
        if payload.llm_config_id is not None:
            llm_config = await self.llm_configs_service.get_llm_config_for_chat(
                payload.llm_config_id,
                user_id,
            )
        else:
            try:
                llm_config = await self.llm_configs_service.get_default_llm_config(user_id)
            except AppError as exc:
                if exc.code == ErrorCode.RESOURCE_NOT_FOUND:
                    raise AppError(
                        code=ErrorCode.LLM_CONFIG_INVALID,
                        message="当前没有可用的 LLM 配置，请先完成模型配置",
                    ) from exc
                raise

        default_template = await self._get_default_persona_template()
        if default_template is None:
            raise AppError(
                code=ErrorCode.RESOURCE_NOT_FOUND,
                message="系统默认性格模板不存在",
            )

        await self._ensure_first_message_not_duplicated(user_id, payload.client_message_id)

        # 客户端在写入前构建，API Key 解密失败时不会留下空会话。
        llm_client = self.llm_client_factory(llm_config)
        now = utc_now()

        try:
            conversation = Conversations(
                user_id=user_id,
                title=None,
                llm_config_id=llm_config.id,
                status=ConversationStatus.active.value,
                last_message_at=now,
            )
            self.db.add(conversation)
            await self.db.flush()

            settings = ConversationAISettings(
                conversation_id=conversation.id,
                persona_key=default_template.key,
                persona_prompt=default_template.persona_prompt,
                ai_name="小语",
                user_alias="你",
            )
            self.db.add(settings)

            user_message = Message(
                conversation_id=conversation.id,
                seq=1,
                role=MessageRole.user.value,
                content=payload.content,
                status=MessageStatus.completed.value,
                reply_to_id=None,
                client_message_id=payload.client_message_id,
                completed_at=now,
            )
            self.db.add(user_message)
            await self.db.flush()

            # 占位消息
            assistant_message = Message(
                conversation_id=conversation.id,
                seq=2,
                role=MessageRole.assistant.value,
                content="",
                status=MessageStatus.pending.value,
                reply_to_id=user_message.id,
                client_message_id=None,
                completed_at=None,
            )
            self.db.add(assistant_message)
            await self.db.flush()

            snapshot = self._build_snapshot(
                assistant_message.id,
                llm_config=llm_config,
                settings=settings,
            )
            self.db.add(snapshot)

            await self.db.commit()
            await self._refresh_context_objects(
                conversation,
                settings,
                user_message,
                assistant_message,
                snapshot,
            )
        except Exception:
            await self.db.rollback()
            raise

        llm_request = self._build_llm_request(
            settings=settings,
            messages=[LLMMessage(role=MessageRole.user.value, content=payload.content)],
        )
        return ChatStreamContext(
            conversation=conversation,
            settings=settings,
            user_message=user_message,
            assistant_message=assistant_message,
            snapshot=snapshot,
            llm_config=llm_config,
            llm_client=llm_client,
            llm_request=llm_request,
        )

    async def prepare_existing_chat(
        self,
        user_id: UUID,
        conversation_id: UUID,
        payload: ChatMessageRequest,
    ) -> ChatStreamContext:
        """为已有会话创建一轮新的用户消息、助手占位消息和快照。"""
        # 给 conversation 行加 SELECT ... FOR UPDATE 行锁：
        # - 防止删除/归档请求在本事务正在创建消息时把会话状态改掉；
        # - 也防止两个并发发送请求同时读取“当前没有生成中消息”后各自插入助手消息；
        # - 锁会在下面初始短事务 commit 时释放，后续 LLM 流式调用不会长期占用锁。
        conversation = await self.conversations_service.get_conversation_for_user(
            conversation_id,
            user_id,
            for_update=True,
        )

        if conversation.llm_config_id is None:
            raise AppError(
                code=ErrorCode.LLM_CONFIG_INVALID,
                message="当前会话没有可用的 LLM 配置",
            )
        llm_config = await self.llm_configs_service.get_llm_config_for_chat(
            conversation.llm_config_id,
            user_id,
        )
        settings = await self._get_conversation_settings(conversation.id)
        # 判断是否正在生成
        await self._ensure_no_active_generation(conversation.id)
        # 判断是否重复消息
        await self._ensure_message_not_duplicated(conversation.id, payload.client_message_id)

        history_result = await self.db.execute(
            select(Message)
            .where(
                Message.conversation_id == conversation.id,
                Message.status == MessageStatus.completed.value,
                Message.role.in_([MessageRole.user.value, MessageRole.assistant.value]),
            )
            .order_by(Message.seq.desc())
            .limit(50)
        )
        history = list(reversed(history_result.scalars().all()))

        llm_client = self.llm_client_factory(llm_config)
        now = utc_now()

        try:
            next_seq = await self._get_next_seq(conversation.id)
            user_message = Message(
                conversation_id=conversation.id,
                seq=next_seq,
                role=MessageRole.user.value,
                content=payload.content,
                status=MessageStatus.completed.value,
                reply_to_id=None,
                client_message_id=payload.client_message_id,
                completed_at=now,
            )
            self.db.add(user_message)
            await self.db.flush()

            assistant_message = Message(
                conversation_id=conversation.id,
                seq=next_seq + 1,
                role=MessageRole.assistant.value,
                content="",
                status=MessageStatus.pending.value,
                reply_to_id=user_message.id,
                client_message_id=None,
                completed_at=None,
            )
            self.db.add(assistant_message)
            await self.db.flush()

            snapshot = self._build_snapshot(
                assistant_message.id,
                llm_config=llm_config,
                settings=settings,
            )
            self.db.add(snapshot)
            conversation.last_message_at = now
            await self.db.commit()
            await self._refresh_context_objects(
                conversation,
                settings,
                user_message,
                assistant_message,
                snapshot,
            )
        except Exception:
            await self.db.rollback()
            raise

        llm_messages = [
            LLMMessage(role=item.role, content=item.content)
            for item in history
            if item.role in (MessageRole.user.value, MessageRole.assistant.value)
        ]
        llm_messages.append(LLMMessage(role=MessageRole.user.value, content=payload.content))
        llm_request = self._build_llm_request(settings=settings, messages=llm_messages)
        return ChatStreamContext(
            conversation=conversation,
            settings=settings,
            user_message=user_message,
            assistant_message=assistant_message,
            snapshot=snapshot,
            llm_config=llm_config,
            llm_client=llm_client,
            llm_request=llm_request,
        )

    async def stream_reply(self, context: ChatStreamContext) -> AsyncIterator[ChatStreamEvent]:
        """消费 LLM 流并转换为前端约定的聊天 SSE 事件。"""
        yield ChatStreamEvent(
            event="message.started",
            data={
                "conversation": self._serialize_conversation(
                    context.conversation,
                    context.llm_config,
                ),
                "userMessage": self._serialize_message(context.user_message),
                "assistantMessage": self._serialize_message(
                    context.assistant_message,
                    context.snapshot,
                ),
            },
        )

        accumulated_parts: list[str] = []
        prompt_tokens = 0
        completion_tokens = 0
        finish_reason: str | None = None

        try:
            async for llm_event in context.llm_client.stream(context.llm_request):
                if isinstance(llm_event, LLMTextDelta):
                    accumulated_parts.append(llm_event.text)
                    yield ChatStreamEvent(
                        event="message.delta",
                        data={
                            "messageId": str(context.assistant_message.id),
                            "delta": llm_event.text,
                        },
                    )
                elif isinstance(llm_event, LLMUsage):
                    prompt_tokens = llm_event.input_tokens
                    completion_tokens = llm_event.output_tokens
                    yield ChatStreamEvent(
                        event="message.usage",
                        data={
                            "messageId": str(context.assistant_message.id),
                            "promptTokens": prompt_tokens,
                            "completionTokens": completion_tokens,
                            "totalTokens": prompt_tokens + completion_tokens,
                        },
                    )
                elif isinstance(llm_event, LLMCompleted):
                    finish_reason = llm_event.finish_reason

            await self._complete_generation(
                context,
                content="".join(accumulated_parts),
                prompt_tokens=prompt_tokens,
                completion_tokens=completion_tokens,
                finish_reason=finish_reason,
            )
            yield ChatStreamEvent(
                event="message.completed",
                data={
                    "message": self._serialize_message(
                        context.assistant_message,
                        context.snapshot,
                    ),
                },
            )
        except asyncio.CancelledError:
            await self._mark_canceled(context, "".join(accumulated_parts))
            raise
        except Exception as exc:
            code, message = self._map_stream_error(exc)
            if isinstance(exc, AppError):
                logger.warning("聊天生成失败: code=%s message=%s", code, message)
            else:
                logger.exception("聊天生成出现未预期异常")
            await self._mark_failed(
                context,
                content="".join(accumulated_parts),
                error_code=code,
                error_message=message,
            )
            yield ChatStreamEvent(
                event="message.failed",
                data={"code": code, "message": message, "data": None},
            )

    async def _complete_generation(
        self,
        context: ChatStreamContext,
        *,
        content: str,
        prompt_tokens: int,
        completion_tokens: int,
        finish_reason: str | None,
    ) -> None:
        """完成消息、快照和自动标题的短事务。"""
        completed_at = utc_now()
        context.assistant_message.content = content
        context.assistant_message.status = MessageStatus.completed.value
        context.assistant_message.completed_at = completed_at

        context.snapshot.prompt_tokens = prompt_tokens
        context.snapshot.completion_tokens = completion_tokens
        context.snapshot.total_tokens = prompt_tokens + completion_tokens
        context.snapshot.finish_reason = finish_reason
        context.snapshot.error_code = None
        context.snapshot.error_message = None

        if context.conversation.title is None:
            title = derive_conversation_title(content)
            if title:
                # 带 title IS NULL 条件，避免用户手动改名后又被自动标题覆盖。
                await self.db.execute(
                    update(Conversations)
                    .where(
                        Conversations.id == context.conversation.id,
                        Conversations.title.is_(None),
                    )
                    .values(title=title, updated_at=completed_at)
                )

        try:
            await self.db.commit()
            await self.db.refresh(context.assistant_message)
            await self.db.refresh(context.snapshot)
            await self.db.refresh(context.conversation)
        except Exception:
            await self.db.rollback()
            raise

    async def _mark_failed(
        self,
        context: ChatStreamContext,
        *,
        content: str,
        error_code: int,
        error_message: str,
    ) -> None:
        """流式失败时在独立短事务中记录可读错误信息。"""
        now = utc_now()
        context.assistant_message.content = content
        context.assistant_message.status = MessageStatus.failed.value
        context.assistant_message.completed_at = now
        context.snapshot.error_code = error_code
        context.snapshot.error_message = error_message
        context.snapshot.finish_reason = None
        try:
            await self.db.commit()
        except Exception:
            await self.db.rollback()
            logger.exception("保存聊天失败状态失败: message_id=%s", context.assistant_message.id)

    async def _mark_canceled(self, context: ChatStreamContext, content: str) -> None:
        """客户端断开或停止生成时保存已有的部分回复。"""
        context.assistant_message.content = content
        context.assistant_message.status = MessageStatus.canceled.value
        context.assistant_message.completed_at = utc_now()
        context.snapshot.finish_reason = "canceled"
        context.snapshot.error_code = None
        context.snapshot.error_message = None
        try:
            await self.db.commit()
        except Exception:
            await self.db.rollback()
            logger.exception("保存聊天取消状态失败: message_id=%s", context.assistant_message.id)

    async def _get_default_persona_template(self) -> PersonaTemplate | None:
        return await self.persona_templates_service.get_default_persona_template()

    async def _get_conversation_settings(self, conversation_id: UUID) -> ConversationAISettings:
        settings = await self.db.scalar(
            select(ConversationAISettings).where(
                ConversationAISettings.conversation_id == conversation_id
            )
        )
        if settings is None:
            raise AppError(
                code=ErrorCode.RESOURCE_NOT_FOUND,
                message="会话人格配置不存在",
            )
        return settings

    async def _ensure_first_message_not_duplicated(
        self,
        user_id: UUID,
        client_message_id: str,
    ) -> None:
        query = (
            select(Message.id)
            .join(Conversations, Conversations.id == Message.conversation_id)
            .where(
                Conversations.user_id == user_id,
                Message.client_message_id == client_message_id,
            )
            .limit(1)
        )
        if await self.db.scalar(query) is not None:
            raise AppError(
                code=ErrorCode.IDEMPOTENCY_CONFLICT,
                message="该消息已经发送，请勿重复提交",
            )

    async def _ensure_message_not_duplicated(
        self,
        conversation_id: UUID,
        client_message_id: str,
    ) -> None:
        query = (
            select(Message.id)
            .where(
                Message.conversation_id == conversation_id,
                Message.client_message_id == client_message_id,
            )
            .limit(1)
        )
        if await self.db.scalar(query) is not None:
            raise AppError(
                code=ErrorCode.IDEMPOTENCY_CONFLICT,
                message="该消息已经发送，请勿重复提交",
            )

    async def _ensure_no_active_generation(self, conversation_id: UUID) -> None:
        query = (
            select(Message.id)
            .where(
                Message.conversation_id == conversation_id,
                Message.role == MessageRole.assistant.value,
                Message.status.in_([MessageStatus.pending.value, MessageStatus.streaming.value]),
            )
            .limit(1)
        )
        if await self.db.scalar(query) is not None:
            raise AppError(
                code=ErrorCode.GENERATION_IN_PROGRESS,
                message="当前会话已有回复正在生成",
            )

    async def _get_next_seq(self, conversation_id: UUID) -> int:
        max_seq = await self.db.scalar(
            select(Message.seq)
            .where(Message.conversation_id == conversation_id)
            .order_by(Message.seq.desc())
            .limit(1)
        )
        return int(max_seq or 0) + 1

    def _build_snapshot(
        self,
        message_id: UUID,
        *,
        llm_config: LlmConfigs,
        settings: ConversationAISettings,
    ) -> MessageSnapshot:
        """在生成开始前固化本次实际使用的模型和人格配置。

        快照保存的是值副本，而不是可变的配置引用：后续修改 LLM 配置或当前会话人格时，
        已经生成的历史消息仍然能够解释当时使用的模型、提示词和称呼。
        这里不复制 API Key，避免敏感凭据进入用于前端展示和问题排查的快照记录。
        """
        # 模型配置和人格配置在同一个数据库事务中写入，保证消息、快照和生成上下文一致。
        return MessageSnapshot(
            message_id=message_id,
            llm_config_id=llm_config.id,
            llm_config_name=llm_config.name,
            protocol=llm_config.protocol,
            model=llm_config.model,
            model_params=dict(llm_config.default_params or {}),
            persona_key=settings.persona_key,
            persona_prompt=settings.persona_prompt,
            ai_name=settings.ai_name,
            user_alias=settings.user_alias,
            prompt_tokens=0,
            completion_tokens=0,
            total_tokens=0,
            finish_reason=None,
            error_code=None,
            error_message=None,
        )

    def _build_llm_request(
        self,
        *,
        settings: ConversationAISettings,
        messages: list[LLMMessage],
    ) -> LLMRequest:
        system_prompt = (
            f"{settings.persona_prompt.strip()}\n\n"
            "【人格执行要求】\n"
            "请优先按上述人格设定的句长、用词、情绪反应和互动方式回应，"
            "不要混入默认的 AI 助手、客服或心理咨询师腔调。"
            "除非用户明确要求，不要习惯性把所有回答整理成固定分点、总结和建议清单。\n\n"
            f"你的自称是「{settings.ai_name}」，请称呼用户为「{settings.user_alias}」。"
        )
        return LLMRequest(system_prompt=system_prompt, messages=messages)

    def _serialize_conversation(
        self,
        conversation: Conversations,
        llm_config: LlmConfigs,
    ) -> dict[str, Any]:
        data = ConversationOut.model_validate(conversation).model_copy(
            update={
                "llm_config_name": llm_config.name,
                "last_message_preview": "正在生成回复…",
            }
        )
        return data.model_dump(mode="json", by_alias=True)

    def _serialize_message(
        self,
        message: Message,
        snapshot: MessageSnapshot | None = None,
    ) -> dict[str, Any]:
        metadata = MessageMetadataOut()
        if snapshot is not None:
            metadata = MessageMetadataOut(
                model=snapshot.model,
                llm_config_name=snapshot.llm_config_name,
                persona_key=snapshot.persona_key,
                usage=MessageUsageOut(
                    prompt_tokens=snapshot.prompt_tokens,
                    completion_tokens=snapshot.completion_tokens,
                    total_tokens=snapshot.total_tokens,
                ),
                finish_reason=snapshot.finish_reason,
                error_code=snapshot.error_code,
                error_message=snapshot.error_message,
            )
        data = MessageOut.model_validate(message).model_copy(update={"metadata": metadata})
        return data.model_dump(mode="json", by_alias=True)

    async def _refresh_context_objects(
        self,
        conversation: Conversations,
        settings: ConversationAISettings,
        user_message: Message,
        assistant_message: Message,
        snapshot: MessageSnapshot,
    ) -> None:
        await self.db.refresh(conversation)
        await self.db.refresh(settings)
        await self.db.refresh(user_message)
        await self.db.refresh(assistant_message)
        await self.db.refresh(snapshot)

    @staticmethod
    def _map_stream_error(exc: Exception) -> tuple[int, str]:
        if isinstance(exc, AppError):
            return exc.code, exc.message
        return ErrorCode.LLM_UPSTREAM_ERROR.value, "AI 服务暂时不可用，请稍后重试"
