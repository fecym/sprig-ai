import uuid
from datetime import timedelta

import jwt
from pwdlib import PasswordHash

from app.db.session import settings
from app.utils.time import utc_now

password_hash = PasswordHash.recommended()
ALGORITHM = "HS256"


def get_password_hash(password: str) -> str:
    return password_hash.hash(password)

def verify_password(password: str, hashed_password: str) -> bool:
    return password_hash.verify(password, hashed_password)


def create_access_token(user_id: uuid.UUID) -> tuple[str, dict]:
    now = utc_now()
    jti = str(uuid.uuid4())
    expires_at = now + timedelta(days=settings.access_token_expire_days)

    payload = {
        "sub": str(user_id),
        "jti": jti,
        "iat": now,
        "exp": expires_at,
    }

    token = jwt.encode(payload, settings.secret_key, algorithm=ALGORITHM)
    return token, {"jti": jti, "expires_at": expires_at}
