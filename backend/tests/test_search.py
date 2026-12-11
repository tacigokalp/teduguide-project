"""IT-API-009: the search endpoint. Needs the seeded local database; skipped without it."""
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import get_settings
from app.core.text import fold_tr
from app.db.seed import load_seed, run_seed
from app.db.session import get_engine
from app.main import app


@pytest.fixture
async def client():
    eng = create_async_engine(get_settings().database_url)
    try:
        async with eng.connect() as conn:
            await conn.execute(text("SELECT 1 FROM locations LIMIT 1"))
        await run_seed(eng, load_seed())
    except (OSError, SQLAlchemyError):
        await eng.dispose()
        pytest.skip("database with tables not available")
    await eng.dispose()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c:
        yield c
    # Each test has its own event loop, so the app's cached connections must not be reused.
    await get_engine().dispose()
    get_engine.cache_clear()


def test_fold_of_query():
    assert fold_tr("İbadethane") == "ibadethane"


async def test_exact_code_is_first(client: AsyncClient):
    code = load_seed()["locations"][0]["code"]
    r = await client.get("/api/v1/locations/search", params={"q": code.lower()})
    assert r.status_code == 200
    assert r.json()[0]["code"] == code


async def test_turkish_letters_ignored(client: AsyncClient):
    r = await client.get("/api/v1/locations/search", params={"q": "ibadethane"})
    assert "D-IBD0" in [x["code"] for x in r.json()]


async def test_typo_still_finds(client: AsyncClient):
    r = await client.get("/api/v1/locations/search", params={"q": "ibadetane"})
    assert "D-IBD0" in [x["code"] for x in r.json()]


async def test_empty_q_is_validation_error(client: AsyncClient):
    r = await client.get("/api/v1/locations/search", params={"q": ""})
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "VALIDATION_ERROR"
