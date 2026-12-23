"""业务状态码和业务异常。

这里只关心“业务上出了什么问题”：
- ErrorCode：前后端统一的业务状态码；
- AppError：Service 抛出的可预期业务异常，只包含 code、message、data。

HTTP 状态码不属于业务层。业务码到 HTTP 状态码的映射统一放在
`app.api.exception_handlers`，由 API 层全局异常处理器负责转换。
"""

from __future__ import annotations

from enum import IntEnum
from typing import Any


class ErrorCode(IntEnum):
    """项目统一业务状态码。

    号段约定：
    - 10xxx：通用业务状态码，优先使用
    - 11xxx：认证与权限
    - 12xxx：LLM 与聊天领域
    - 13xxx：服务间调用
    - 19xxx：系统与协议
    - 20xxx 以上：后续正式业务模块按模块分配
    """

    SUCCESS = 0  # 请求成功

    # 10xxx：通用业务状态码，优先复用，不要按表重复定义
    VALIDATION_ERROR = 10000  # 参数或业务字段校验失败
    RESOURCE_NOT_FOUND = 10001  # 数据不存在
    RESOURCE_ALREADY_EXISTS = 10002  # 创建时发现唯一数据已存在
    RESOURCE_IN_USE = 10003  # 数据仍被引用，不能删除
    RESOURCE_CONFLICT = 10004  # 一般性资源冲突
    RESOURCE_DISABLED = 10005  # 资源已停用，当前不可用
    OPERATION_NOT_ALLOWED = 10006  # 当前状态不允许执行该操作
    UNSUPPORTED_OPERATION = 10007  # 系统不支持该操作类型
    DATA_VERSION_CONFLICT = 10008  # 乐观锁版本冲突
    IDEMPOTENCY_CONFLICT = 10009  # 幂等键冲突或重复提交
    QUOTA_EXCEEDED = 10010  # 配额或额度不足
    RATE_LIMITED = 10011  # 请求频率过高
    OPERATION_FAILED = 10012  # 无法归入更具体码的通用操作失败
    INVALID_PARAM = 10013  # 无效的参数

    # 11xxx：认证与权限
    AUTH_INVALID_CREDENTIALS = 11000  # 用户名、手机号或密码错误
    AUTH_TOKEN_INVALID = 11001  # Token 缺失、无效或签名错误
    AUTH_TOKEN_EXPIRED = 11002  # Access Token 已过期
    AUTH_SESSION_REVOKED = 11003  # 登录会话已注销
    ACCOUNT_DISABLED = 11004  # 账号被禁用
    ACCOUNT_LOCKED = 11005  # 账号因安全原因被锁定
    FORBIDDEN = 11006  # 已登录但没有权限
    UNAUTHORIZED = 11007  # 需要登录但未提供有效身份

    # 12xxx：LLM 与聊天领域专属状态码
    LLM_CONFIG_INVALID = 12000  # 当前会话没有可用的 LLM 配置
    LLM_UPSTREAM_ERROR = 12001  # 模型厂商调用失败
    LLM_UPSTREAM_TIMEOUT = 12002  # 模型厂商响应超时
    LLM_UPSTREAM_RATE_LIMITED = 12003  # 模型厂商限流
    CONTEXT_TOO_LONG = 12004  # 当前消息或上下文超过模型限制
    GENERATION_INTERRUPTED = 12005  # 服务异常导致生成中断
    GENERATION_IN_PROGRESS = 12006  # 同一会话已有生成任务

    # 13xxx：服务间调用
    UPSTREAM_SERVICE_ERROR = 13000  # 下游服务失败或非 2xx
    UPSTREAM_SERVICE_TIMEOUT = 13001  # 下游服务调用超时
    UPSTREAM_SERVICE_INVALID_RESPONSE = 13002  # 下游响应不符合统一契约

    # 19xxx：系统与 HTTP 协议
    INTERNAL_ERROR = 19000  # 未处理的内部异常
    SERVICE_UNAVAILABLE = 19001  # 服务维护或暂时不可用
    NOT_IMPLEMENTED = 19002  # 功能尚未实现
    METHOD_NOT_ALLOWED = 19003  # HTTP 方法不被允许
    HTTP_ERROR = 19004  # 未归类的框架 HTTP 异常


class AppError(Exception):
    """可以直接暴露给 API 调用方的业务异常。

    Service 遇到可预期的业务错误时直接 raise，不要 return 错误对象。
    AppError 不携带 HTTP 状态码，HTTP 状态由 API 层根据 code 统一映射。

    示例：
        raise AppError(
            code=ErrorCode.RESOURCE_ALREADY_EXISTS,
            message="同名记录已存在",
        )
    """

    def __init__(
        self,
        *,
        code: ErrorCode | int,
        message: str,
        data: Any | None = None,
    ) -> None:
        super().__init__(message)
        self.code = int(code)
        self.message = message
        # 错误场景下的 data 可用于字段校验详情或本地开发调试信息，默认 null。
        self.data = data
