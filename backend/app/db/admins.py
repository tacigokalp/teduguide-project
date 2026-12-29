"""Database work for the admin accounts (A-17)."""

from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.passwords import hash_password
from app.core.tokens import REFRESH_DAYS, hash_refresh_token, make_refresh_token
from app.db.models import AdminAction, AdminRefreshToken, AdminUser


async def find_admin(session: AsyncSession, username: str) -> AdminUser | None:
    found = await session.scalars(select(AdminUser).where(AdminUser.username == username))
    return found.one_or_none()


async def new_refresh_token(session: AsyncSession, admin_id: int) -> str:
    """Stores the hash and returns the real token. The caller commits."""
    now = datetime.now(UTC)
    await session.execute(  # clean up: expired rows of this admin are of no use
        delete(AdminRefreshToken).where(
            AdminRefreshToken.admin_id == admin_id, AdminRefreshToken.expires_at <= now
        )
    )
    token = make_refresh_token()
    session.add(
        AdminRefreshToken(
            admin_id=admin_id,
            token_hash=hash_refresh_token(token),
            expires_at=now + timedelta(days=REFRESH_DAYS),
        )
    )
    return token


async def use_refresh_token(session: AsyncSession, token: str) -> AdminUser | None:
    """Uses the token up and returns its admin. None if it is unknown, used or expired.

    One UPDATE does the check and the change together, so two requests at the same moment
    cannot both use the same token. The caller commits.
    """
    now = datetime.now(UTC)
    admin_id = await session.scalar(
        update(AdminRefreshToken)
        .where(
            AdminRefreshToken.token_hash == hash_refresh_token(token),
            AdminRefreshToken.revoked_at.is_(None),
            AdminRefreshToken.expires_at > now,
        )
        .values(revoked_at=now)
        .returning(AdminRefreshToken.admin_id)
    )
    if admin_id is None:
        return None
    admin = await session.get(AdminUser, admin_id)
    return admin if admin is not None and admin.is_active else None


async def save_admin(session: AsyncSession, username: str, password: str, role: str) -> bool:
    """Adds an account, or gives an existing one a new password and role. True = it is new.

    Old refresh tokens are deleted, so a changed password also ends the old logins
    (an access token already given out still works until its 15 minutes are over).
    """
    admin = await find_admin(session, username)
    is_new = admin is None
    if admin is None:
        admin = AdminUser(username=username, password_hash=hash_password(password), role=role)
        session.add(admin)
    else:
        admin.password_hash = hash_password(password)
        admin.role = role
        await session.execute(
            delete(AdminRefreshToken).where(AdminRefreshToken.admin_id == admin.id)
        )
    await session.commit()
    return is_new


async def newest_actions(
    session: AsyncSession, limit: int = 100
) -> list[tuple[AdminAction, str | None]]:
    """The audit log, newest first: (action, username). No username if the account is gone."""
    rows = await session.execute(
        select(AdminAction, AdminUser.username)
        .outerjoin(AdminUser, AdminUser.id == AdminAction.admin_id)
        .order_by(AdminAction.id.desc())
        .limit(limit)
    )
    return [(action, username) for action, username in rows]
