"""示例模块的业务逻辑。

这一层直接用 SQLAlchemy AsyncSession 查询和写入 Model：
- Router 不写 SQL；
- Model 只定义表结构；
- 业务校验、事务提交/回滚和数据库操作集中在 Service。
"""

from __future__ import annotations

from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError, ErrorCode
from app.models.demo_note import DemoNoteModel


class DemoNoteService:
    """示例记录的业务操作。"""

    def __init__(self, session: AsyncSession) -> None:
        # Session 由 FastAPI 依赖注入，Service 不自行创建数据库连接。
        self._session = session

    async def list_notes(self) -> list[DemoNoteModel]:
        """按创建时间倒序查询列表。只读操作不需要显式 commit。"""
        statement = select(DemoNoteModel).order_by(
            DemoNoteModel.created_at.desc(),
            DemoNoteModel.id.desc(),
        )
        return list((await self._session.scalars(statement)).all())

    async def get_note(self, note_id: UUID) -> DemoNoteModel:
        """查询单条记录；不存在时抛出统一 AppError，由全局异常处理器返回 404。"""
        note = await self._session.get(DemoNoteModel, note_id)
        if note is None:
            raise AppError(
                code=ErrorCode.RESOURCE_NOT_FOUND,
                message="示例记录不存在",
            )
        return note

    async def create_note(
        self,
        *,
        title: str,
        content: str = "",
        is_published: bool = False,
    ) -> DemoNoteModel:
        """创建记录并统一提交事务。

        标题重复属于通用业务场景，因此复用 RESOURCE_ALREADY_EXISTS，
        不需要为 demo_notes 再定义一个专属错误码。
        """
        normalized_title = self._normalize_title(title)
        normalized_content = self._normalize_content(content)

        # 演示用 Service 层查重；正式高并发写入还应配合数据库唯一索引兜底。
        existing_id = await self._session.scalar(
            select(DemoNoteModel.id).where(DemoNoteModel.title == normalized_title)
        )
        if existing_id is not None:
            raise AppError(
                code=ErrorCode.RESOURCE_ALREADY_EXISTS,
                message="同名示例记录已存在",
            )

        note = DemoNoteModel(
            title=normalized_title,
            content=normalized_content,
            is_published=is_published,
        )
        self._session.add(note)
        try:
            await self._session.commit()
            # created_at / updated_at 使用数据库默认值，提交后刷新一次拿到完整数据。
            await self._session.refresh(note)
            return note
        except Exception:
            await self._session.rollback()
            raise

    async def update_note(
        self,
        note_id: UUID,
        *,
        title: str | None = None,
        content: str | None = None,
        is_published: bool | None = None,
    ) -> DemoNoteModel:
        """只更新调用方传入的字段，未传字段保持原值。"""
        note = await self.get_note(note_id)
        if title is not None:
            normalized_title = self._normalize_title(title)
            existing_id = await self._session.scalar(
                select(DemoNoteModel.id).where(
                    DemoNoteModel.title == normalized_title,
                    DemoNoteModel.id != note.id,
                )
            )
            if existing_id is not None:
                raise AppError(
                    code=ErrorCode.RESOURCE_ALREADY_EXISTS,
                    message="同名示例记录已存在",
                )
            note.title = normalized_title
        if content is not None:
            note.content = self._normalize_content(content)
        if is_published is not None:
            note.is_published = is_published

        try:
            await self._session.commit()
            # Base.updated_at 使用 onupdate=func.now()，提交后刷新拿到最新更新时间。
            await self._session.refresh(note)
            return note
        except Exception:
            await self._session.rollback()
            raise

    async def delete_note(self, note_id: UUID) -> None:
        """删除记录并在同一个短事务中提交。"""
        note = await self.get_note(note_id)
        try:
            await self._session.delete(note)
            await self._session.commit()
        except Exception:
            await self._session.rollback()
            raise

    @staticmethod
    def _normalize_title(title: str) -> str:
        """实体层兜底校验，避免绕过 HTTP Schema 时写入非法标题。"""
        normalized = title.strip()
        if not normalized or len(normalized) > 100:
            raise AppError(
                code=ErrorCode.VALIDATION_ERROR,
                message="标题长度需为 1～100 个字符",
            )
        return normalized

    @staticmethod
    def _normalize_content(content: str) -> str:
        """限制正文长度，防止超大内容直接进入数据库。"""
        if len(content) > 5000:
            raise AppError(
                code=ErrorCode.VALIDATION_ERROR,
                message="内容不能超过 5000 个字符",
            )
        return content
