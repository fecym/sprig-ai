"""LLM 配置业务逻辑。"""

import logging
from uuid import UUID

from pydantic import SecretStr
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.crypto import encrypt_api_key, get_api_key_last4
from app.core.errors import AppError, ErrorCode
from app.llm.types import LLMMessage, LLMRequest, LLMTextDelta
from app.models import LlmConfigs
from app.models.llm_configs import TestStatus
from app.schemas.llm_configs import (
    CreateLLMConfigRequest,
    LLMConfigTestResult,
    UpdateLLMConfigRequest,
)
from app.services.llm_runtime_config import create_llm_client
from app.utils.date import Stopwatch, utc_now

logger = logging.getLogger(__name__)

DEFAULT_CONFIG_CONSTRAINT = "ix_llm_profile_unique_default"


class LlmConfigsService:
    """当前用户的 LLM 配置读写服务。"""

    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def get_llm_configs(self, user_id: UUID) -> list[LlmConfigs]:
        """按默认优先、创建时间倒序返回当前用户的配置。"""
        query = (
            select(LlmConfigs)
            .where(LlmConfigs.user_id == user_id)
            .order_by(LlmConfigs.created_at.desc())
        )
        result = await self.db.execute(query)
        return list(result.scalars().all())

    async def get_default_llm_config(self, user_id: UUID) -> LlmConfigs:
        query = select(LlmConfigs).where(
            LlmConfigs.user_id == user_id,
            LlmConfigs.is_default.is_(True),
            LlmConfigs.enabled.is_(True),
        )
        result = await self.db.execute(query)
        llm_conf = result.scalar_one_or_none()
        if not llm_conf:
            raise AppError(
                code=ErrorCode.RESOURCE_NOT_FOUND,
                message="用户没有启用的 LLM 配置",
            )
        return llm_conf

    async def get_llm_config_for_chat(
        self,
        llm_config_id: UUID,
        user_id: UUID,
    ) -> LlmConfigs:
        """查询可用于发起聊天的模型配置，同时校验归属和启用状态。"""
        query = select(LlmConfigs).where(
            LlmConfigs.id == llm_config_id,
            LlmConfigs.user_id == user_id,
            LlmConfigs.enabled.is_(True),
        )
        result = await self.db.execute(query)
        llm_config = result.scalar_one_or_none()
        if llm_config is None:
            raise AppError(
                code=ErrorCode.LLM_CONFIG_INVALID,
                message="当前会话没有可用的 LLM 配置",
            )
        return llm_config

    async def create_llm_config(
        self,
        payload: CreateLLMConfigRequest,
        user_id: UUID,
    ) -> LlmConfigs:
        """创建 LLM 配置；设为默认时自动取消该用户原来的默认配置。"""
        query = select(LlmConfigs).where(
            LlmConfigs.user_id == user_id,
            LlmConfigs.name == payload.name,
            LlmConfigs.model == payload.model,
        )
        result = await self.db.execute(query)
        if result.scalar_one_or_none():
            raise AppError(
                code=ErrorCode.RESOURCE_ALREADY_EXISTS,
                message="同名 LLM 配置已存在",
            )

        if payload.is_default and not payload.enabled:
            raise AppError(
                code=ErrorCode.OPERATION_NOT_ALLOWED,
                message="停用的配置不能设为默认配置",
            )

        ciphertext, last4 = self._encrypt_optional_api_key(payload.api_key)
        llm_config = LlmConfigs(
            user_id=user_id,
            name=payload.name,
            protocol=payload.protocol.value,
            base_url=payload.base_url,
            api_key_last4=last4,
            api_key_ciphertext=ciphertext,
            model=payload.model,
            # JSONB 只能接收可 JSON 序列化的 dict，不能直接塞 Pydantic 模型。
            default_params=payload.default_params.model_dump(mode="json"),
            max_context_tokens=payload.max_context_tokens,
            is_default=payload.is_default,
            enabled=payload.enabled,
        )

        try:
            if payload.is_default:
                await self._clear_default_config(user_id)
            self.db.add(llm_config)
            await self.db.commit()
            await self.db.refresh(llm_config)
        except IntegrityError as exc:
            await self.db.rollback()
            self._raise_write_error(exc, action="创建")

        return llm_config

    async def delete_llm_config(self, llm_config_id: UUID, user_id: UUID) -> bool:
        """删除 LLM 配置。"""
        llm_config = await self._get_user_config(llm_config_id, user_id)
        if llm_config is None:
            raise AppError(
                code=ErrorCode.RESOURCE_NOT_FOUND,
                message="LLM 配置不存在",
            )
        await self.db.delete(llm_config)
        await self.db.commit()
        return True

    async def update_llm_config(
        self,
        llm_config_id: UUID,
        payload: UpdateLLMConfigRequest,
        user_id: UUID,
    ) -> LlmConfigs:
        """更新配置；默认配置的切换在同一事务内完成。"""
        data = payload.model_dump(exclude_unset=True)
        if not data:
            raise AppError(
                code=ErrorCode.INVALID_PARAM,
                message="没有需要更新的字段",
            )

        llm_config = await self._get_user_config(llm_config_id, user_id)

        next_enabled = data.get("enabled", llm_config.enabled)
        if data.get("is_default") is True:
            if not next_enabled:
                raise AppError(
                    code=ErrorCode.OPERATION_NOT_ALLOWED,
                    message="停用的配置不能设为默认配置",
                )
            # 同一事务内先取消旧默认，再设置当前配置，避免触发部分唯一索引。
            await self._clear_default_config(user_id, exclude_id=llm_config_id)
        elif data.get("enabled") is False:
            # 停用当前默认配置时，自动取消默认状态，保证“默认配置必须启用”。
            data["is_default"] = False

        for key, value in data.items():
            if key == "api_key":
                secret = value.get_secret_value() if isinstance(value, SecretStr) else value
                ciphertext, last4 = self._encrypt_optional_api_key(secret)
                llm_config.api_key_ciphertext = ciphertext
                llm_config.api_key_last4 = last4
            elif key == "protocol" and value is not None:
                llm_config.protocol = value.value
            else:
                setattr(llm_config, key, value)

        try:
            await self.db.commit()
            await self.db.refresh(llm_config)
        except IntegrityError as exc:
            await self.db.rollback()
            self._raise_write_error(exc, action="修改")

        return llm_config

    async def test_llm_config(
        self,
        llm_config_id: UUID,
        user_id: UUID,
    ) -> LLMConfigTestResult:
        """调用模型测试连接，并持久化最近测试状态和时间。"""
        llm_config = await self._get_user_config(llm_config_id, user_id)

        try:
            client = create_llm_client(llm_config)
        except AppError:
            # 配置或密钥错误保留原业务码，不要误报成上游服务故障。
            await self._save_test_result(llm_config, success=False)
            raise

        timer = Stopwatch()
        timer.start()
        first_token_ms: int | None = None
        try:
            content_parts: list[str] = []
            # stream() 返回 async_generator，必须使用 async for 消费，不能 await。
            async for event in client.stream(
                LLMRequest(messages=[LLMMessage(role="user", content="Hi")])
            ):
                if isinstance(event, LLMTextDelta):
                    if first_token_ms is None:
                        # 中途查看耗时，不停止计时器，后续仍可继续统计完整流耗时。
                        first_token_ms = timer.elapsed_ms()
                        logger.debug("LLM 执行中，执行时间 first_token_ms: %s", first_token_ms)
                    content_parts.append(event.text)
            result_content = "".join(content_parts)
        except AppError:
            timer.elapsed_ms(stop=True)
            await self._save_test_result(llm_config, success=False)
            raise
        except Exception as exc:
            timer.elapsed_ms(stop=True)
            await self._save_test_result(llm_config, success=False)
            logger.exception("LLM 配置测试异常: config_id=%s", llm_config_id)
            raise AppError(
                code=ErrorCode.LLM_UPSTREAM_ERROR,
                message="LLM 连接测试失败，请检查地址、密钥和模型名称",
            ) from exc

        latency_ms = timer.elapsed_ms(stop=True)
        success = bool(result_content.strip())
        await self._save_test_result(llm_config, success=success)
        logger.info(
            "LLM 配置测试完成: config_id=%s success=%s latency_ms=%s first_token_ms=%s",
            llm_config_id,
            success,
            latency_ms,
            first_token_ms,
        )

        if not success:
            raise AppError(
                code=ErrorCode.OPERATION_FAILED,
                message="LLM 测试失败，模型没有返回有效内容",
            )

        return LLMConfigTestResult(
            success=True,
            message="连接成功，模型响应正常",
            latency_ms=latency_ms,
        )

    async def _save_test_result(self, llm_config: LlmConfigs, *, success: bool) -> None:
        """直接更新 ORM 测试字段；这些字段不属于客户端 UpdateLLMConfigRequest。"""
        llm_config.last_test_status = (
            TestStatus.success.value if success else TestStatus.failed.value
        )
        llm_config.last_test_at = utc_now()
        try:
            await self.db.commit()
            await self.db.refresh(llm_config)
        except Exception as exc:
            await self.db.rollback()
            logger.exception("保存 LLM 测试结果失败: config_id=%s", llm_config.id)
            raise AppError(
                code=ErrorCode.OPERATION_FAILED,
                message="保存 LLM 测试结果失败，请稍后重试",
            ) from exc

    async def _get_user_config(self, llm_config_id: UUID, user_id: UUID) -> LlmConfigs:
        """只允许查询当前用户自己的配置。"""
        query = select(LlmConfigs).where(
            LlmConfigs.user_id == user_id,
            LlmConfigs.id == llm_config_id,
        )
        result = await self.db.execute(query)
        llm_config = result.scalar_one_or_none()
        if llm_config is None:
            raise AppError(
                code=ErrorCode.RESOURCE_NOT_FOUND,
                message="LLM 配置不存在",
            )

        return llm_config

    async def _clear_default_config(
        self,
        user_id: UUID,
        *,
        exclude_id: UUID | None = None,
    ) -> None:
        """取消当前用户的默认配置，不提交事务，由调用方统一提交。"""
        stmt = update(LlmConfigs).where(
            LlmConfigs.user_id == user_id,
            LlmConfigs.is_default.is_(True),
        )
        if exclude_id is not None:
            stmt = stmt.where(LlmConfigs.id != exclude_id)
        await self.db.execute(stmt.values(is_default=False))

    @staticmethod
    def _raise_write_error(exc: IntegrityError, *, action: str) -> None:
        """把数据库完整性异常转换为稳定的业务错误，避免把 SQL 暴露给前端。"""
        constraint_name = getattr(exc.orig, "constraint_name", None)
        is_default_conflict = constraint_name == DEFAULT_CONFIG_CONSTRAINT or (
            DEFAULT_CONFIG_CONSTRAINT in str(exc.orig)
        )
        if is_default_conflict:
            logger.warning("默认 LLM 配置唯一约束冲突: %s", exc.orig)
            raise AppError(
                code=ErrorCode.RESOURCE_CONFLICT,
                message="同一用户只能有一个默认 LLM 配置，请刷新后重试",
            ) from exc

        logger.exception("%s LLM 配置失败", action)
        raise AppError(
            code=ErrorCode.OPERATION_FAILED,
            message=f"{action} LLM 配置失败，请检查配置内容",
        ) from exc

    @staticmethod
    def _encrypt_optional_api_key(
        api_key: SecretStr | str | None,
    ) -> tuple[str | None, str | None]:
        if api_key is None:
            return None, None

        if isinstance(api_key, SecretStr):
            plaintext = api_key.get_secret_value().strip()
        else:
            plaintext = api_key.strip()
        if not plaintext:
            return None, None

        return encrypt_api_key(plaintext), get_api_key_last4(plaintext)
