"""性格模板模型。

系统内置模板和用户自定义模板共用一张表：

- 系统模板：user_id 为空、is_builtin=true，不允许用户修改和删除；
- 用户模板：user_id 为所属用户、is_builtin=false，只允许本人维护；
- is_default 是全系统默认模板标记，仅系统内置模板允许设置。
"""

from __future__ import annotations

from uuid import UUID, uuid4

from sqlalchemy import JSON, Boolean, CheckConstraint, ForeignKey, Index, String, Text, Uuid, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class PersonaTemplate(Base):
    """性格模板表。"""

    __tablename__ = "persona_templates"

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    # 系统模板为 NULL，用户自定义模板记录所属用户。
    user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
        comment="所属用户；系统模板为空",
    )
    is_builtin: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        comment="是否系统内置模板",
    )
    is_default: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        comment="是否系统默认模板，仅系统内置模板可设置",
    )
    key: Mapped[str] = mapped_column(
        String(64),
        nullable=False,
        unique=True,
        comment="稳定的模板业务标识，创建后不可修改",
    )
    name: Mapped[str] = mapped_column(String(100), nullable=False, comment="模板展示名称")
    description: Mapped[str] = mapped_column(
        Text,
        nullable=False,
        default="",
        comment="给前端展示的简短说明",
    )
    highlights: Mapped[list[str]] = mapped_column(
        JSON().with_variant(JSONB(), "postgresql"),
        nullable=False,
        default=list,
        comment="前端展示特点标签，不参与模型提示词",
    )
    persona_prompt: Mapped[str] = mapped_column(
        Text,
        nullable=False,
        comment="性格和表达方式提示词；会话配置会复制一份允许单独修改",
    )

    @property
    def is_editable(self) -> bool:
        """系统模板只读，用户自定义模板允许修改。"""
        return not self.is_builtin

    @property
    def is_deletable(self) -> bool:
        """系统模板不可删除，用户自定义模板允许删除。"""
        return not self.is_builtin

    __table_args__ = (
        CheckConstraint(
            "(is_builtin AND user_id IS NULL) OR (NOT is_builtin AND user_id IS NOT NULL)",
            name="ck_persona_templates_builtin_owner",
        ),
        CheckConstraint(
            "NOT is_default OR is_builtin",
            name="ck_persona_templates_default_builtin_only",
        ),
        Index(
            "uq_persona_templates_single_default",
            "is_default",
            unique=True,
            postgresql_where=text("is_default = true"),
            sqlite_where=text("is_default = 1"),
        ),
        Index("ix_persona_templates_owner_builtin", "user_id", "is_builtin"),
    )
