"""Shapes of the admin endpoints. The field names are the ones in docs/api-contract.md, 2.6."""

from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field


class LoginIn(BaseModel):
    username: str = Field(min_length=1, max_length=100)
    password: str = Field(min_length=1, max_length=200)


class RefreshIn(BaseModel):
    refreshToken: str = Field(min_length=1, max_length=200)


class TokensOut(BaseModel):
    accessToken: str
    refreshToken: str
    expiresIn: int  # seconds


class AuditOut(BaseModel):
    id: int
    adminId: str
    action: str
    table: str | None
    recordId: int | None
    performedAt: datetime
    diff: dict[str, Any] | None
