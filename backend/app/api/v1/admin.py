"""Admin login and the lock on every admin endpoint (A-17, docs/api-contract.md section 2.6).

Two routers:
- `public`: login and refresh. They cannot ask for a token, because they give it.
- `protected`: everything else. The lock is on the whole router, so a new endpoint is locked
  even if we forget about it.
"""

from collections.abc import Awaitable, Callable
from functools import lru_cache
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.errors import ApiError
from app.core.passwords import hash_password, verify_password
from app.core.ratelimit import RateLimiter
from app.core.tokens import ACCESS_MINUTES, is_safe_secret, make_access_token, read_access_token
from app.db.admins import find_admin, new_refresh_token, newest_actions, use_refresh_token
from app.db.models import AdminUser
from app.db.session import get_session
from app.schemas.admin import AuditOut, LoginIn, RefreshIn, TokensOut

Session = Annotated[AsyncSession, Depends(get_session)]
Bearer = Annotated[HTTPAuthorizationCredentials | None, Depends(HTTPBearer(auto_error=False))]

# 5 tries per minute from one address. The second limit is for one account from all addresses
# together: the address comes from a header that an attacker can fake.
tries_per_address = RateLimiter(5)
tries_per_account = RateLimiter(20)


def get_secret() -> str:
    secret = get_settings().jwt_secret
    if not is_safe_secret(secret):
        raise ApiError(503, "ADMIN_LOGIN_OFF", "Admin login is off: JWT_SECRET is not set.")
    return secret


Secret = Annotated[str, Depends(get_secret)]


# ------------------------------------------------------------------ the lock


async def current_admin(bearer: Bearer, secret: Secret, session: Session) -> AdminUser:
    """Who is asking? 401 without a valid token.

    The account is read again on every request, so a closed account stops working at once.
    """
    admin_id = read_access_token(bearer.credentials, secret) if bearer else None
    admin = await session.get(AdminUser, admin_id) if admin_id is not None else None
    if admin is None or not admin.is_active:
        raise HTTPException(401, "Please log in.")
    return admin


CurrentAdmin = Annotated[AdminUser, Depends(current_admin)]


def require_role(role: str) -> Callable[..., Awaitable[None]]:
    """The lock. An `admin` may do everything, an `editor` only what asks for "editor"."""

    async def check(admin: CurrentAdmin) -> None:
        if admin.role not in ("admin", role):
            raise HTTPException(403, "Your account may not do this.")

    return check


public = APIRouter(prefix="/admin")
protected = APIRouter(prefix="/admin", dependencies=[Depends(require_role("editor"))])


# ------------------------------------------------------------------ login


@lru_cache
def nobody_hash() -> str:
    """A hash to check against when the username does not exist (see login)."""
    return hash_password("nobody has this password")


async def give_tokens(session: AsyncSession, admin: AdminUser, secret: str) -> TokensOut:
    refresh = await new_refresh_token(session, admin.id)
    await session.commit()
    return TokensOut(
        accessToken=make_access_token(admin.id, secret),
        refreshToken=refresh,
        expiresIn=ACCESS_MINUTES * 60,
    )


@public.post("/login", response_model=TokensOut)
async def login(body: LoginIn, request: Request, secret: Secret, session: Session) -> TokensOut:
    address = request.client.host if request.client else "unknown"
    if not (tries_per_address.allow(address) and tries_per_account.allow(body.username)):
        raise HTTPException(429, "Too many tries. Please wait a minute.")

    admin = await find_admin(session, body.username)
    # Always do the slow hash check, also for an unknown user. Otherwise a fast answer would
    # tell an attacker that the username does not exist. In a thread, because it would block
    # everyone else's requests.
    stored = admin.password_hash if admin else await run_in_threadpool(nobody_hash)
    password_ok = await run_in_threadpool(verify_password, stored, body.password)
    if admin is None or not admin.is_active or not password_ok:
        raise ApiError(401, "INVALID_CREDENTIALS", "Wrong username or password.")
    return await give_tokens(session, admin, secret)


@public.post("/refresh", response_model=TokensOut)
async def refresh(body: RefreshIn, secret: Secret, session: Session) -> TokensOut:
    admin = await use_refresh_token(session, body.refreshToken)
    if admin is None:
        raise ApiError(401, "INVALID_REFRESH", "Please log in again.")
    return await give_tokens(session, admin, secret)


# ------------------------------------------------------------------ audit log


@protected.get(
    "/audit", response_model=list[AuditOut], dependencies=[Depends(require_role("admin"))]
)
async def audit(session: Session) -> list[AuditOut]:
    return [
        AuditOut(
            id=a.id,
            adminId=username or "deleted",
            action=a.action,
            table=a.table_name,
            recordId=a.record_id,
            performedAt=a.performed_at,
            diff=a.diff,
        )
        for a, username in await newest_actions(session)
    ]
