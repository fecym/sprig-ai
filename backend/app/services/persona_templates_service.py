"""性格模板业务逻辑。"""

from __future__ import annotations

from uuid import UUID, uuid4

from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError, ErrorCode
from app.models import ConversationAISettings, PersonaTemplate
from app.schemas.persona_templates import (
    PersonaTemplateCreateRequest,
    PersonaTemplateUpdateRequest,
)


class PersonaTemplatesService:
    """性格模板查询、用户自定义模板维护和内置模板保护。"""

    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def list_persona_templates(self, user_id: UUID) -> list[PersonaTemplate]:
        """返回系统内置模板和当前用户自己的模板。"""
        query = (
            select(PersonaTemplate)
            .where(
                or_(
                    PersonaTemplate.user_id.is_(None),
                    PersonaTemplate.user_id == user_id,
                )
            )
            .order_by(
                PersonaTemplate.is_default.desc(),
                PersonaTemplate.is_builtin.desc(),
                PersonaTemplate.created_at.asc(),
            )
        )
        result = await self.db.execute(query)
        return list(result.scalars().all())

    async def get_persona_template(
        self,
        template_id: UUID,
        user_id: UUID,
    ) -> PersonaTemplate:
        """查询当前用户可见的模板，不能访问其他用户的私有模板。"""
        query = select(PersonaTemplate).where(
            PersonaTemplate.id == template_id,
            or_(
                PersonaTemplate.user_id.is_(None),
                PersonaTemplate.user_id == user_id,
            ),
        )
        result = await self.db.execute(query)
        template = result.scalar_one_or_none()
        if template is None:
            raise AppError(
                code=ErrorCode.RESOURCE_NOT_FOUND,
                message="性格模板不存在",
            )
        return template

    async def get_default_persona_template(self) -> PersonaTemplate | None:
        """获取系统默认模板，供后续会话创建业务使用。"""
        query = select(PersonaTemplate).where(
            PersonaTemplate.is_builtin.is_(True),
            PersonaTemplate.is_default.is_(True),
        )
        return await self.db.scalar(query)

    async def create_persona_template(
        self,
        payload: PersonaTemplateCreateRequest,
        user_id: UUID,
    ) -> PersonaTemplate:
        """创建当前用户的私有性格模板。"""
        name = self._normalize_name(payload.name)
        await self._ensure_name_available(name, user_id)

        template = PersonaTemplate(
            user_id=user_id,
            is_builtin=False,
            is_default=False,
            key=f"custom_{uuid4().hex}",
            name=name,
            description=payload.description.strip(),
            highlights=self._normalize_highlights(payload.highlights),
            persona_prompt=self._normalize_persona_prompt(payload.persona_prompt),
        )
        self.db.add(template)
        try:
            await self.db.commit()
            await self.db.refresh(template)
        except IntegrityError as exc:
            await self.db.rollback()
            raise AppError(
                code=ErrorCode.RESOURCE_ALREADY_EXISTS,
                message="性格模板创建失败，请检查名称",
            ) from exc
        return template

    async def update_persona_template(
        self,
        template_id: UUID,
        payload: PersonaTemplateUpdateRequest,
        user_id: UUID,
    ) -> PersonaTemplate:
        """更新用户自己的性格模板，内置模板不可修改。"""
        template = await self.get_persona_template(template_id, user_id)
        if template.is_builtin:
            raise AppError(
                code=ErrorCode.OPERATION_NOT_ALLOWED,
                message="系统内置性格模板不可修改",
            )

        data = payload.model_dump(exclude_unset=True)
        if not data:
            raise AppError(
                code=ErrorCode.INVALID_PARAM,
                message="没有需要更新的字段",
            )

        if "description" in data:
            template.description = str(data["description"] or "").strip()
        if "highlights" in data:
            template.highlights = self._normalize_highlights(data["highlights"] or [])
        if "persona_prompt" in data:
            template.persona_prompt = self._normalize_persona_prompt(str(data["persona_prompt"]))

        try:
            await self.db.commit()
            await self.db.refresh(template)
        except IntegrityError as exc:
            await self.db.rollback()
            raise AppError(
                code=ErrorCode.OPERATION_FAILED,
                message="修改性格模板失败，请稍后重试",
            ) from exc
        return template

    async def delete_persona_template(self, template_id: UUID, user_id: UUID) -> None:
        """删除用户自己的性格模板；被会话引用的模板不可删除。"""
        template = await self.get_persona_template(template_id, user_id)
        if template.is_builtin:
            raise AppError(
                code=ErrorCode.OPERATION_NOT_ALLOWED,
                message="系统内置性格模板不可删除",
            )

        referenced = await self.db.scalar(
            select(ConversationAISettings.id)
            .where(ConversationAISettings.persona_key == template.key)
            .limit(1)
        )
        if referenced is not None:
            raise AppError(
                code=ErrorCode.RESOURCE_IN_USE,
                message="该性格模板正在被会话使用，无法删除",
            )

        await self.db.delete(template)
        try:
            await self.db.commit()
        except IntegrityError as exc:
            await self.db.rollback()
            raise AppError(
                code=ErrorCode.RESOURCE_IN_USE,
                message="该性格模板正在被会话使用，无法删除",
            ) from exc

    async def _ensure_name_available(self, name: str, user_id: UUID) -> None:
        """同一用户不能使用重复名称，也不能覆盖系统内置模板名称。"""
        query = select(PersonaTemplate.id).where(
            PersonaTemplate.name == name,
            or_(
                PersonaTemplate.user_id.is_(None),
                PersonaTemplate.user_id == user_id,
            ),
        )
        if await self.db.scalar(query) is not None:
            raise AppError(
                code=ErrorCode.RESOURCE_ALREADY_EXISTS,
                message="同名性格模板已存在",
            )

    @staticmethod
    def _normalize_name(name: str) -> str:
        normalized = " ".join(name.split())
        if not normalized:
            raise AppError(
                code=ErrorCode.INVALID_PARAM,
                message="性格模板名称不能为空",
            )
        return normalized

    @staticmethod
    def _normalize_persona_prompt(value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise AppError(
                code=ErrorCode.INVALID_PARAM,
                message="性格内容不能为空",
            )
        return normalized

    @staticmethod
    def _normalize_highlights(highlights: list[str]) -> list[str]:
        return [item.strip() for item in highlights if item.strip()]
