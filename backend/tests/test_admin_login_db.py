"""IT-SEC-001, IT-SEC-002 and the refresh token, against the database (A-17)."""

from datetime import UTC, datetime, timedelta

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from app.api.v1 import admin as admin_api
from app.core.config import get_settings
from app.core.tokens import make_access_token
from app.db.admins import save_admin
from app.db.session import get_engine
from app.main import app

SECRET = "a-long-secret-that-is-only-for-the-tests"
PASSWORD = "blue-table-42"
USERS = {"t-admin": "admin", "t-editor": "editor"}
DELETE_USERS = text("DELETE FROM admin_users WHERE username IN ('t-admin', 't-editor')")


@pytest.fixture
async def db(monkeypatch):
    monkeypatch.setattr(get_settings(), "jwt_secret", SECRET)
    admin_api.tries_per_address.tries.clear()
    admin_api.tries_per_account.tries.clear()
    eng = create_async_engine(get_settings().database_url)
    try:
        async with eng.begin() as conn:
            await conn.execute(DELETE_USERS)
    except (OSError, SQLAlchemyError):
        await eng.dispose()
        pytest.skip("database with tables not available")
    async with AsyncSession(eng) as session:
        for name, role in USERS.items():
            assert await save_admin(session, name, PASSWORD, role)
    yield eng
    async with eng.begin() as conn:
        await conn.execute(DELETE_USERS)
    await eng.dispose()


@pytest.fixture
async def client(db):
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c:
        yield c
    # Each test has its own event loop, so the app's cached connections must not be reused.
    await get_engine().dispose()
    get_engine.cache_clear()


async def login(client, username="t-admin", password=PASSWORD):
    return await client.post(
        "/api/v1/admin/login", json={"username": username, "password": password}
    )


async def refresh(client, token):
    return await client.post("/api/v1/admin/refresh", json={"refreshToken": token})


async def audit(client, token=None):
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    return await client.get("/api/v1/admin/audit", headers=headers)


async def admin_id(db, username="t-admin") -> int:
    async with db.connect() as conn:
        return await conn.scalar(
            text("SELECT id FROM admin_users WHERE username = :u"), {"u": username}
        )


async def test_login_gives_a_token_that_opens_the_door(client):
    r = await login(client)
    assert r.status_code == 200
    assert r.json()["expiresIn"] == 900
    assert (await audit(client, r.json()["accessToken"])).status_code == 200


# IT-SEC-001
async def test_no_token_or_expired_token_gives_401(client, db):
    old = make_access_token(await admin_id(db), SECRET, datetime.now(UTC) - timedelta(minutes=16))
    for token in (None, "nonsense", old):
        r = await audit(client, token)
        assert r.status_code == 401
        assert r.json()["error"]["code"] == "UNAUTHORIZED"


# IT-SEC-001
async def test_editor_may_not_open_an_admin_only_page(client):
    token = (await login(client, "t-editor")).json()["accessToken"]
    r = await audit(client, token)
    assert r.status_code == 403
    assert r.json()["error"]["code"] == "FORBIDDEN"


# IT-SEC-002
async def test_wrong_password_and_unknown_user_look_the_same(client):
    wrong = await login(client, password="wrong")
    unknown = await login(client, username="t-nobody")
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json() == unknown.json()


# IT-SEC-002
async def test_sixth_try_in_a_minute_is_refused(client):
    for _ in range(5):
        assert (await login(client, password="wrong")).status_code == 401
    r = await login(client)  # even the right password has to wait
    assert r.status_code == 429
    assert r.json()["error"]["code"] == "RATE_LIMITED"


async def test_one_account_is_limited_from_many_addresses(client):
    for _ in range(20):
        admin_api.tries_per_address.tries.clear()  # as if every try had another address
        assert (await login(client, password="wrong")).status_code == 401
    admin_api.tries_per_address.tries.clear()
    assert (await login(client)).status_code == 429


async def test_refresh_token_works_once(client):
    first = (await login(client)).json()["refreshToken"]
    r = await refresh(client, first)
    assert r.status_code == 200
    assert (await audit(client, r.json()["accessToken"])).status_code == 200
    again = await refresh(client, first)
    assert again.status_code == 401
    assert again.json()["error"]["code"] == "INVALID_REFRESH"
    assert (await refresh(client, r.json()["refreshToken"])).status_code == 200


async def test_expired_refresh_token_is_refused(client, db):
    token = (await login(client)).json()["refreshToken"]
    async with db.begin() as conn:
        await conn.execute(
            text(
                "UPDATE admin_refresh_tokens SET expires_at = now() - interval '1 minute' "
                "WHERE admin_id = :id"
            ),
            {"id": await admin_id(db)},
        )
    assert (await refresh(client, token)).status_code == 401


async def test_closed_account_stops_at_once(client, db):
    tokens = (await login(client)).json()
    async with db.begin() as conn:
        await conn.execute(
            text("UPDATE admin_users SET is_active = false WHERE username = 't-admin'")
        )
    assert (await audit(client, tokens["accessToken"])).status_code == 401
    assert (await refresh(client, tokens["refreshToken"])).status_code == 401
    assert (await login(client)).status_code == 401


async def test_database_has_no_password_and_no_token(client, db):
    token = (await login(client)).json()["refreshToken"]
    async with db.connect() as conn:
        stored = await conn.scalar(
            text("SELECT password_hash FROM admin_users WHERE username = 't-admin'")
        )
        hashes = (await conn.scalars(text("SELECT token_hash FROM admin_refresh_tokens"))).all()
    assert stored.startswith("$argon2id$")
    assert token not in hashes


async def test_new_password_ends_the_old_logins(client, db):
    token = (await login(client)).json()["refreshToken"]
    async with AsyncSession(db) as session:
        assert not await save_admin(session, "t-admin", "green-chair-77", "admin")
    assert (await refresh(client, token)).status_code == 401
    assert (await login(client)).status_code == 401
    assert (await login(client, password="green-chair-77")).status_code == 200


async def test_audit_shows_who_changed_what(client, db):
    me = await admin_id(db)
    async with db.begin() as conn:
        await conn.execute(
            text(
                "INSERT INTO admin_actions (admin_id, action, table_name, record_id) "
                "VALUES (:id, 'update', 'locations', 5)"
            ),
            {"id": me},
        )
    try:
        row = (await audit(client, (await login(client)).json()["accessToken"])).json()[0]
        assert (row["adminId"], row["action"], row["table"], row["recordId"]) == (
            "t-admin",
            "update",
            "locations",
            5,
        )
    finally:
        async with db.begin() as conn:
            await conn.execute(text("DELETE FROM admin_actions WHERE admin_id = :id"), {"id": me})


async def test_login_is_off_with_the_example_secret(client, monkeypatch):
    monkeypatch.setattr(get_settings(), "jwt_secret", "change-me")
    r = await login(client)
    assert r.status_code == 503
    assert r.json()["error"]["code"] == "ADMIN_LOGIN_OFF"


async def test_every_admin_address_is_locked(client):
    """If somebody adds an admin endpoint outside the locked router, this test fails."""
    paths = {
        (method.upper(), path)
        for path, methods in app.openapi()["paths"].items()
        if path.startswith("/api/v1/admin/")
        for method in methods
    }
    public = {("POST", "/api/v1/admin/login"), ("POST", "/api/v1/admin/refresh")}
    assert public < paths
    for method, path in paths - public:
        url = path.replace("{", "").replace("}", "")
        assert (await client.request(method, url)).status_code == 401, (method, path)
