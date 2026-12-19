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

from app.core.error_codes import ErrorCode
from app.core.exceptions import AppError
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
                status_code=404,
                code=ErrorCode.DEMO_NOTE_NOT_FOUND.value,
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
        """创建记录并统一提交事务。"""
        note = DemoNoteModel(
            title=self._normalize_title(title),
            content=self._normalize_content(content),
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
            note.title = self._normalize_title(title)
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
                status_code=422,
                code=ErrorCode.DEMO_NOTE_INVALID.value,
                message="标题长度需为 1～100 个字符",
            )
        return normalized

    @staticmethod
    def _normalize_content(content: str) -> str:
        """限制正文长度，防止超大内容直接进入数据库。"""
        if len(content) > 5000:
            raise AppError(
                status_code=422,
                code=ErrorCode.DEMO_NOTE_INVALID.value,
                message="内容不能超过 5000 个字符",
            )
        return content
