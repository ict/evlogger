import hashlib
import secrets
from datetime import UTC, datetime, timedelta
from typing import Annotated

import bcrypt
import jwt
from fastapi import Depends, HTTPException
from fastapi.security import OAuth2PasswordBearer
from jwt.exceptions import InvalidTokenError
from starlette import status

from app.core import config
from app.core.db import AsyncIOMotorClient, get_database
from app.models.users import TokenData, UserInDb
from app.operations.users import ApiTokenCrudOp, UserCrudOp

SECRET_KEY = config.API_SECRET_KEY
ALGORITHM = config.API_ALGORITHM
ACCESS_TOKEN_EXPIRE_MINUTES = config.API_ACCESS_TOKEN_EXPIRE_MINUTES
oauth2_scheme = OAuth2PasswordBearer(tokenUrl='users/token')

# Precomputed bcrypt hash used to equalize login timing when a username does not exist.
_DUMMY_PASSWORD_HASH = bcrypt.hashpw(b'dummy-password-for-timing', bcrypt.gensalt()).decode()


def _bcrypt_input(password: str) -> bytes:
    # bcrypt only uses the first 72 bytes; bcrypt>=5 raises instead of truncating.
    return password.encode()[:72]


def verify_password(plain_password, hashed_password):
    return bcrypt.checkpw(_bcrypt_input(plain_password), hashed_password.encode())


def get_password_hash(password):
    return bcrypt.hashpw(_bcrypt_input(password), bcrypt.gensalt()).decode()


def authenticate_user(user: UserInDb | None, password: str) -> bool:
    if not user:
        verify_password(password, _DUMMY_PASSWORD_HASH)
        return False
    return verify_password(password, user.password_hash)


def create_access_token(data: dict, expires_delta: timedelta | None = None):
    to_encode = data.copy()
    if expires_delta:
        expire = datetime.now(UTC) + expires_delta
    else:
        expire = datetime.now(UTC) + timedelta(minutes=15)
    to_encode.update({'exp': expire})
    encoded_jwt = jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)
    return encoded_jwt


def generate_api_token() -> tuple[str, str, str]:
    """Return (raw_token, token_hash, preview) for a new long-lived API token."""
    raw = config.API_TOKEN_PREFIX + secrets.token_urlsafe(32)
    return raw, hash_api_token(raw), raw[:10] + '…' + raw[-4:]


def hash_api_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode('utf-8')).hexdigest()


def _credentials_exception() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail='Could not validate credentials',
        headers={'WWW-Authenticate': 'Bearer'},
    )


async def _resolve_api_token(token: str, db: AsyncIOMotorClient) -> UserInDb | None:
    api_token = await ApiTokenCrudOp.get_by_property(db, 'token_hash', hash_api_token(token))
    if api_token is None:
        return None
    if api_token.expires_at is not None and api_token.expires_at < datetime.now(UTC):
        return None
    user = await UserCrudOp.get_by_id(db, api_token.owner_id)
    if user is None:
        return None
    await ApiTokenCrudOp.touch_last_used(db, api_token.id, datetime.now(UTC))
    return user


async def _resolve_jwt_user(token: str, db: AsyncIOMotorClient) -> UserInDb | None:
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        user_id: str | None = payload.get('sub')
        if not user_id:
            return None
        token_data = TokenData(user_id=user_id)
    except InvalidTokenError:
        return None
    return await UserCrudOp.get_by_id(db, token_data.user_id)


async def get_current_user(
    token: Annotated[str, Depends(oauth2_scheme)], db: Annotated[AsyncIOMotorClient, Depends(get_database)]
) -> UserInDb:
    if token.startswith(config.API_TOKEN_PREFIX):
        user = await _resolve_api_token(token, db)
    else:
        user = await _resolve_jwt_user(token, db)
    if user is None:
        raise _credentials_exception()
    return user


async def get_current_active_user(current_user: Annotated[UserInDb, Depends(get_current_user)]) -> UserInDb:
    if current_user.disabled:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail='Inactive user')
    return current_user


async def get_current_session_user(
    token: Annotated[str, Depends(oauth2_scheme)], db: Annotated[AsyncIOMotorClient, Depends(get_database)]
) -> UserInDb:
    """Require an interactive JWT session (rejects long-lived clk_ API tokens and disabled users)."""
    if token.startswith(config.API_TOKEN_PREFIX):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail='API tokens cannot be used for this endpoint',
        )
    user = await _resolve_jwt_user(token, db)
    if user is None:
        raise _credentials_exception()
    if user.disabled:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail='Inactive user')
    return user


async def get_current_admin_user(current_user: Annotated[UserInDb, Depends(get_current_session_user)]) -> UserInDb:
    if not current_user.is_admin:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail='Admin access required')
    return current_user
