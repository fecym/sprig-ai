"""SQLAlchemy 声明式基类。

公共 Base 统一提供 created_at 和 updated_at，业务 Model 继承后无需重复声明。
"""

from datetime import datetime

from sqlalchemy import DateTime, func
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

from app.db.types import UTCDateTime
from app.utils.time import utc_now


class Base(DeclarativeBase):
    created_at: Mapped[datetime] = mapped_column(
        UTCDateTime, default=utc_now, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        UTCDateTime,
        default=utc_now,
        server_default=func.now(),
        onupdate=func.now(),
    )
