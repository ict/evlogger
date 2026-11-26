from datetime import datetime

from pydantic import BaseModel, Field, field_validator

from app.models.helpers import DbIdMixin


class User(BaseModel):
    username: str
    email: str | None = None
    full_name: str | None = None
    disabled: bool | None = None
    is_admin: bool = False


class UserWithPasswordHash(User):
    password_hash: str


class UserInDb(UserWithPasswordHash, DbIdMixin):
    pass


class UserRegister(BaseModel):
    username: str = Field(..., min_length=1, max_length=64)
    password: str = Field(..., min_length=8, max_length=72)
    email: str | None = Field(default=None, max_length=254)
    full_name: str | None = Field(default=None, max_length=120)

    @field_validator('password')
    @classmethod
    def validate_password_bytes(cls, value: str) -> str:
        if len(value.encode('utf-8')) > 72:
            msg = 'Password must be at most 72 bytes'
            raise ValueError(msg)
        return value


class Token(BaseModel):
    access_token: str
    token_type: str


class TokenData(BaseModel):
    user_id: str | None = None


class ApiTokenCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    expires_at: datetime | None = None


class ApiToken(BaseModel):
    name: str
    owner_id: str
    token_hash: str
    preview: str
    created_at: datetime
    last_used_at: datetime | None = None
    expires_at: datetime | None = None


class ApiTokenInDb(ApiToken, DbIdMixin):
    pass


class ApiTokenPublic(DbIdMixin):
    name: str
    preview: str
    created_at: datetime
    last_used_at: datetime | None = None
    expires_at: datetime | None = None


class ApiTokenCreated(ApiTokenPublic):
    token: str
