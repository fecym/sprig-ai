"""API 层公共依赖。

这里同时负责：
- 创建请求级 Service；
- 注册 OpenAPI Bearer 安全方案；
- 校验 JWT 和 user_token，向受保护接口提供当前用户。
"""

from __future__ import annotations

import hmac
from typing import Annotated
from uuid import UUID

import jwt
from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError, ErrorCode
from app.core.security import decode_access_token
from app.db.session import get_db_session
from app.models.user import User, UserToken
from app.services.chat_service import ChatService
from app.services.conversations_service import ConversationsService
from app.services.llm_configs_service import LlmConfigsService
from app.services.messages_service import MessagesService
from app.services.persona_templates_service import PersonaTemplatesService
from app.services.snapshot_service import SnapshotService
from app.services.user import UserService
from app.utils.date import utc_now

DbSession = Annotated[AsyncSession, Depends(get_db_session)]

# HTTPBearer 会向 OpenAPI 注册 HTTP Bearer 安全方案。
# auto_error=False 让缺少 token 时也走项目统一的 AppError 和 {code,message,data} 响应。
bearer_scheme = HTTPBearer(
    scheme_name="BearerAuth",
    bearerFormat="JWT",
    description="在登录接口获取 access_token 后粘贴到这里，Swagger 会自动添加 Bearer 前缀。",
    auto_error=False,
)

BearerCredentials = Annotated[
    HTTPAuthorizationCredentials | None,
    Depends(bearer_scheme),
]


def get_user_service(db: DbSession) -> UserService:
    """为每个请求构造用户 Service。"""
    return UserService(db)


UserServiceDep = Annotated[UserService, Depends(get_user_service)]


async def get_current_user(
    credentials: BearerCredentials,
    db: DbSession,
) -> User:
    """校验 JWT 和 user_token，返回当前登录用户。

    单账号单会话模式下，除了 JWT 签名和过期时间，还必须比较 jti 与 user_token。
    新设备登录或退出登录后，旧 JWT 的 jti 不再匹配，会立即失效。
    """
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise AppError(
            code=ErrorCode.AUTH_TOKEN_INVALID,
            message="请先登录",
        )

    token = credentials.credentials
    try:
        payload = decode_access_token(token)
    except jwt.ExpiredSignatureError:
        raise AppError(
            code=ErrorCode.AUTH_TOKEN_EXPIRED,
            message="登录已过期，请重新登录",
        ) from None
    except jwt.InvalidTokenError:
        raise AppError(
            code=ErrorCode.AUTH_TOKEN_INVALID,
            message="登录凭证无效",
        ) from None

    subject = payload.get("sub")
    jti = payload.get("jti")
    if not isinstance(subject, str) or not isinstance(jti, str):
        raise AppError(
            code=ErrorCode.AUTH_TOKEN_INVALID,
            message="登录凭证格式不正确",
        )

    try:
        user_id = UUID(subject)
    except ValueError:
        raise AppError(
            code=ErrorCode.AUTH_TOKEN_INVALID,
            message="登录凭证格式不正确",
        ) from None

    token_record = await db.scalar(select(UserToken).where(UserToken.user_id == user_id))
    if token_record is None or not hmac.compare_digest(token_record.jti, jti):
        raise AppError(
            code=ErrorCode.AUTH_SESSION_REVOKED,
            message="登录状态已失效，请重新登录",
        )

    if token_record.expires_at <= utc_now():
        raise AppError(
            code=ErrorCode.AUTH_TOKEN_EXPIRED,
            message="登录已过期，请重新登录",
        )

    user = await db.get(User, user_id)
    if user is None:
        raise AppError(
            code=ErrorCode.AUTH_SESSION_REVOKED,
            message="登录状态已失效，请重新登录",
        )
    if user.status != "active":
        raise AppError(
            code=ErrorCode.ACCOUNT_DISABLED,
            message="账号已被禁用",
        )

    return user


# 后续受保护接口只需要声明 current_user: CurrentUserDep，即可自动完成认证，
# 同时在 Swagger/OpenAPI 中显示锁形图标和全局 Authorize 配置。
CurrentUserDep = Annotated[User, Depends(get_current_user)]


def get_llm_configs_service(db: DbSession) -> LlmConfigsService:
    """为每个请求构造 LlmConfigsService。"""
    return LlmConfigsService(db)


LlmConfigsServiceDep = Annotated[LlmConfigsService, Depends(get_llm_configs_service)]


def get_persona_templates_service(db: DbSession) -> PersonaTemplatesService:
    """为每个请求构造 PersonaTemplatesService。"""
    return PersonaTemplatesService(db)


PersonaTemplatesServiceDep = Annotated[
    PersonaTemplatesService,
    Depends(get_persona_templates_service),
]


def get_conversations_service(
    db: DbSession,
) -> ConversationsService:
    """为每个请求构造 ConversationsService。"""
    return ConversationsService(db)


ConversationsServiceDep = Annotated[ConversationsService, Depends(get_conversations_service)]


def get_chat_service(
    db: DbSession,
    llm_configs_service: LlmConfigsServiceDep,
    persona_templates_service: PersonaTemplatesServiceDep,
    conversations_service: ConversationsServiceDep,
) -> ChatService:
    """为每个请求构造 ChatService，所有 Service 共享同一请求级 AsyncSession。"""
    return ChatService(
        db=db,
        llm_configs_service=llm_configs_service,
        persona_templates_service=persona_templates_service,
        conversations_service=conversations_service,
    )


ChatServiceDep = Annotated[ChatService, Depends(get_chat_service)]


def get_messages_service(
    db: DbSession,
) -> MessagesService:
    """为每个请求构造 MessagesService。"""
    return MessagesService(db)


MessagesServiceDep = Annotated[MessagesService, Depends(get_messages_service)]


def get_snapshot_service(db: DbSession) -> SnapshotService:
    """为每个请求构造 SnapshotService。"""
    return SnapshotService(db)


SnapshotServiceDep = Annotated[SnapshotService, Depends(get_snapshot_service)]
