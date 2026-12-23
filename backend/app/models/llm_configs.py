# | 字段                    | 类型           | 约束与说明      |
# |-----------------------|--------------|------------|
# | `id`                  | UUID         | 主键         |
# | `user_id`             | UUID         | 所属用户       |
# | `name`                | varchar(100) | 用户自定义名称    |
# | `protocol`            | varchar      | 响应协议枚举     |
# | `base_url`            | text         | 服务根地址      |
# | `api_key_ciphertext`  | bytea        | API Key 密文 |
# | `api_key_last4`       | varchar(4)   | 仅用于展示      |
# | `model`               | varchar      | 模型名称       |
# | `default_params`      | jsonb        | 温度、最大输出等参数 |
# | `max_context_tokens`  | integer      | 可空，上下文预算   |
# | `is_default`          | boolean      | 是否为用户默认配置  |
# | `enabled`             | boolean      | 是否可被新会话选择  |
# | `last_test_at`        | timestamptz  | 最近测试时间     |
# | `last_test_status`    | varchar      | 最近测试结果     |
# | `created_at`          | timestamptz  | 创建时间       |
# | `updated_at`          | timestamptz  | 更新时间       |
from datetime import datetime
from enum import StrEnum
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import Boolean, ForeignKey, Index, Integer, String, Uuid, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.db.types import UTCDateTime


class LLMProtocol(StrEnum):
    """模型服务接口协议。"""

    chat_completions = "chat_completions"
    responses = "responses"


class TestStatus(StrEnum):
    """测试状态。"""

    not_started = "not-started"
    success = "success"
    failed = "failed"


class LlmConfigs(Base):
    __tablename__ = "llm_configs"
    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False, comment="所属用户"
    )
    name: Mapped[str] = mapped_column(String(100), nullable=False, comment="用户自定义名称")
    protocol: Mapped[str] = mapped_column(
        String(30),
        nullable=False,
        default=LLMProtocol.chat_completions.value,
        server_default=LLMProtocol.chat_completions.value,
        comment="响应协议枚举: chat_completions | responses",
    )
    base_url: Mapped[str] = mapped_column(String(255), nullable=False, comment="服务根地址")
    api_key_ciphertext: Mapped[str | None] = mapped_column(
        String(255), nullable=False, comment="API Key 密文"
    )
    api_key_last4: Mapped[str | None] = mapped_column(
        String(4), nullable=False, comment="仅用于展示"
    )
    model: Mapped[str] = mapped_column(String(50), nullable=False, comment="模型名称")
    default_params: Mapped[dict[str, Any]] = mapped_column(
        JSONB,
        nullable=False,
        comment="默认参数",
    )
    max_context_tokens: Mapped[int] = mapped_column(
        Integer, nullable=True, comment="最大上下文长度"
    )
    # 只能有一个默认配置
    is_default: Mapped[bool] = mapped_column(Boolean, nullable=False, comment="是否为默认配置")
    enabled: Mapped[bool] = mapped_column(
        Boolean, nullable=False, comment="是否启用", default=False
    )
    last_test_at: Mapped[datetime] = mapped_column(
        UTCDateTime(timezone=True), nullable=True, comment="最近测试时间"
    )
    last_test_status: Mapped[str] = mapped_column(
        String(10),
        nullable=True,
        comment="最近测试状态",
        default=TestStatus.not_started.value,
        server_default=TestStatus.not_started.value,
    )

    @property
    def has_api_key(self) -> bool:
        """响应模型使用，不把 ciphertext 暴露给前端。"""
        return self.api_key_ciphertext is not None

    # postgresql_where=(is_default == True) 依然会报错，使用 text("is_default = true") 替代
    __table_args__ = (
        # 同一 user_id 下，只允许有一条 is_default=True 的记录
        Index(
            "ix_llm_profile_unique_default",
            "user_id",
            unique=True,
            postgresql_where=text("is_default = true"),
        ),
    )
