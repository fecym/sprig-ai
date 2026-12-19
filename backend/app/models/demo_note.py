"""示例模块的数据库模型。

按照项目的简化分层，SQLAlchemy Model 直接定义数据库表；
Service 直接使用该模型完成查询和写入，不再额外包一层 Repository。
"""

from __future__ import annotations

from uuid import UUID, uuid4

from sqlalchemy import Boolean, String, Text, Uuid, false
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class DemoNoteModel(Base):
    """对应 `demo_notes` 表。"""

    __tablename__ = "demo_notes"

    # UUID 由应用侧生成，便于 Service 在写入前直接拿到主键。
    id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True),
        primary_key=True,
        default=uuid4,
    )
    title: Mapped[str] = mapped_column(String(100), nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False, default="")
    is_published: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=false(),
    )
