"""用户注册、登录和单会话 token 的业务逻辑。

Service 直接操作 SQLAlchemy Model 和 AsyncSession，不额外引入 Repository。
"""

from typing import Any
from uuid import UUID

from sqlalchemy import delete, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import security
from app.core.errors import AppError, ErrorCode
from app.models.user import User, UserToken
from app.schemas.user import (
    UserCreateRequest,
    UserLoginOut,
    UserLoginRequest,
    UserOut,
    UserUpdateRequest,
)


class UserService:
    """用户认证相关的业务服务。"""

    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def get_user_by_identifiers(
        self,
        username: str | None,
        phone: str | None,
        *,
        active_only: bool = False,
    ) -> User | None:
        """按用户名或手机号查询用户。

        注册查重时不限制状态，避免禁用账号占用唯一用户名/手机号后再次注册；
        登录时只允许 active 用户。
        """
        conditions = []
        if username:
            # 交叉检查两列，避免某个用户手机号与另一个用户用户名相同。
            conditions.extend(
                [
                    User.username == username,
                    User.phone == username,
                ]
            )
        if phone:
            conditions.extend(
                [
                    User.phone == phone,
                    User.username == phone,
                ]
            )
        if not conditions:
            return None

        stmt = select(User).where(or_(*conditions))
        if active_only:
            stmt = stmt.where(User.status == "active")

        res = await self.db.execute(stmt)
        return res.scalars().first()

    async def get_user_token(self, user_id: UUID) -> UserToken | None:
        """查询用户当前唯一的登录会话记录。"""
        stmt = select(UserToken).where(UserToken.user_id == user_id)
        res = await self.db.execute(stmt)
        return res.scalar_one_or_none()

    async def update_token(self, user_id: UUID, meta: dict[str, Any]) -> bool:
        """更新已有会话的 jti 和过期时间；token 原文不保存到数据库。"""
        stmt = (
            update(UserToken)
            .where(UserToken.user_id == user_id)
            .values(
                jti=meta["jti"],
                expires_at=meta["expires_at"],
            )
            .returning(UserToken.id)
        )
        res = await self.db.execute(stmt)
        updated_id = res.scalar_one_or_none()
        await self.db.commit()
        return updated_id is not None

    async def create_token(self, user: User) -> tuple[str, dict[str, Any]]:
        """创建 JWT，并保证一个用户只保留一条有效会话记录。"""
        token, meta = security.create_access_token(user.id)
        existing_token = await self.get_user_token(user.id)

        if existing_token:
            updated = await self.update_token(user.id, meta)
            if not updated:
                raise AppError(
                    code=ErrorCode.INTERNAL_ERROR,
                    message="登录状态创建失败，请稍后重试",
                )
            # 单会话策略下只更新已有记录，不新增第二条 token。
            return token, meta

        new_token = UserToken(
            user_id=user.id,
            expires_at=meta["expires_at"],
            jti=meta["jti"],
        )
        self.db.add(new_token)
        await self.db.commit()
        await self.db.refresh(new_token)
        return token, meta

    async def logout(self, user_id: UUID) -> None:
        """删除当前用户的唯一会话记录，使已签发 JWT 立即失效。"""
        await self.db.execute(delete(UserToken).where(UserToken.user_id == user_id))
        await self.db.commit()

    async def create_user(self, payload: UserCreateRequest) -> UserOut:
        """注册用户并返回可安全暴露给前端的用户信息。"""
        username = payload.username.strip() if payload.username else None
        phone = payload.phone.strip() if payload.phone else None
        existing_user = await self.get_user_by_identifiers(username, phone)
        if existing_user:
            raise AppError(
                code=ErrorCode.RESOURCE_ALREADY_EXISTS,
                message="用户名或手机号已存在",
            )

        # 用户名、手机号都允许不填一个；展示名称也未填时依次使用已有标识兜底。
        display_name = (
            payload.display_name.strip()
            if payload.display_name and payload.display_name.strip()
            else username or phone or "用户"
        )
        user = User(
            username=username,
            password_hash=security.get_password_hash(payload.password),
            phone=phone,
            display_name=display_name,
            status="active",
        )

        self.db.add(user)
        try:
            # 必须 await，否则 AsyncSession 不会真正提交，flush 也不会执行。
            await self.db.commit()
        except IntegrityError:
            # 并发注册可能绕过前置查询，最终由数据库唯一约束兜底。
            await self.db.rollback()
            raise AppError(
                code=ErrorCode.RESOURCE_ALREADY_EXISTS,
                message="用户名或手机号已存在",
            ) from None

        # refresh 会从数据库取回 created_at 等由数据库生成的字段。
        await self.db.refresh(user)
        return UserOut.model_validate(user)

    async def login(self, payload: UserLoginRequest) -> UserLoginOut:
        """支持用户名或手机号登录，并签发单会话 JWT。"""
        user = await self.get_user_by_identifiers(
            payload.username,
            payload.username,
            active_only=True,
        )
        if not user or not security.verify_password(payload.password, user.password_hash):
            raise AppError(
                code=ErrorCode.AUTH_INVALID_CREDENTIALS,
                message="用户名/手机号或密码错误",
            )

        token, _meta = await self.create_token(user)
        return UserLoginOut(
            access_token=token,
            user=UserOut.model_validate(user),
        )

    async def update(self, payload: UserUpdateRequest, user_id: UUID) -> UserOut:
        data = payload.model_dump(exclude_unset=True)
        if not data:
            raise AppError(code=ErrorCode.INVALID_PARAM, message="没有需要更新的字段")

        user = await self.db.get(User, user_id)
        if user is None:
            raise AppError(code=ErrorCode.RESOURCE_NOT_FOUND, message="用户不存在")

        for key, value in data.items():
            setattr(user, key, value)

        try:
            await self.db.commit()
            await self.db.refresh(user)
        except IntegrityError as e:
            await self.db.rollback()
            raise AppError(code=ErrorCode.OPERATION_FAILED, message="修改用户信息失败") from e
        except Exception:
            await self.db.rollback()
            raise

        return UserOut.model_validate(user)
