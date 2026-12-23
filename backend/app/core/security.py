import uuid
from datetime import timedelta
from typing import Any

import jwt
from pwdlib import PasswordHash

from app.db.session import settings
from app.utils.date import utc_now

password_hash = PasswordHash.recommended()
ALGORITHM = "HS256"


def get_password_hash(password: str) -> str:
    return password_hash.hash(password)


def verify_password(password: str, hashed_password: str) -> bool:
    return password_hash.verify(password, hashed_password)


def decode_access_token(token: str) -> dict[str, Any]:
    """校验 JWT 签名和标准时间字段，并返回 payload。

    业务层需要继续校验 sub、jti 与 user_token，不能只凭 JWT 验签就认为会话有效。
    """
    return jwt.decode(
        token,
        settings.jwt_secret_key,
        algorithms=[ALGORITHM],
        options={"require": ["sub", "jti", "iat", "exp"]},
    )


def create_access_token(user_id: uuid.UUID) -> tuple[str, dict[str, Any]]:
    now = utc_now()
    jti = str(uuid.uuid4())
    expires_at = now + timedelta(days=settings.access_token_expire_days)

    payload = {
        "sub": str(user_id),
        "jti": jti,
        "iat": now,
        "exp": expires_at,
    }

    # JWT 使用环境变量中的独立密钥签名，不要复用数据库密码或其他服务密钥。
    token = jwt.encode(payload, settings.jwt_secret_key, algorithm=ALGORITHM)
    return token, {"jti": jti, "expires_at": expires_at}
