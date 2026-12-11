"""IT-API-001..003 against the real seeded database. Skipped when there is no database."""

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import get_settings
from app.db.seed import load_seed, run_seed
from app.db.session import get_engine
from app.main import app


@pytest.fixture
async def db():
    eng = create_async_engine(get_settings().database_url)
    try:
        async with eng.connect() as conn:
            await conn.execute(text("SELECT 1 FROM locations LIMIT 1"))
    except (OSError, SQLAlchemyError):
        await eng.dispose()
        pytest.skip("database with tables not available")
    await run_seed(eng, load_seed())
    yield eng
    await eng.dispose()


@pytest.fixture
async def client(db):
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c:
        yield c
    # Each test has its own event loop, so the app's cached connections must not be reused.
    await get_engine().dispose()
    get_engine.cache_clear()


async def codes(client: AsyncClient, q: str, **params) -> list[str]:
    r = await client.get("/api/v1/locations/search", params={"q": q, **params})
    assert r.status_code == 200, r.text
    return [x["code"] for x in r.json()]


# IT-API-001
@pytest.mark.parametrize("q", ["capin", "Çapın", "CAPIN", "prof capin", "Prof. Çapın"])
async def test_person_name_finds_the_office_first(client, q):
    assert (await codes(client, q))[0] == "D102"


# IT-API-002
async def test_library_does_not_match_a_person_called_ar(client, db):
    async with db.begin() as conn:  # temporary person, removed again below
        await conn.execute(
            text(
                "INSERT INTO people (full_name, search_text, location_id) "
                "SELECT 'Yağmur Ar', 'yagmur ar', id FROM locations WHERE code = 'D203'"
            )
        )
    try:
        found = await codes(client, "library")
        assert found[0] == "D-LIB"
        assert "D203" not in found
        assert (await codes(client, "yagmur ar"))[0] == "D203"  # whole words do match
    finally:
        async with db.begin() as conn:
            await conn.execute(text("DELETE FROM people WHERE full_name = 'Yağmur Ar'"))


# IT-API-003
@pytest.mark.parametrize("q", ["d232", "D232", "d 232", "D-232."])
async def test_room_code_is_first(client, q):
    assert (await codes(client, q))[0] == "D232"


@pytest.mark.parametrize(
    "q, expected",
    [
        ("ibadethane", "D-IBD0"),
        ("ibadetane", "D-IBD0"),
        ("libary", "D-LIB"),
        ("kutuphane", "D-LIB"),
        ("electronics", "D202"),
        ("clasrom", "D232"),
        ("tuvalt", "D-WC0"),
    ],
)
async def test_words_and_typos(client, q, expected):
    assert expected in await codes(client, q)


@pytest.mark.parametrize("q", ["xyz", "hello", "pizza", "otopark", "kantin"])
async def test_unrelated_words_find_nothing(client, q):
    assert await codes(client, q) == []


async def test_filters_and_limit(client):
    assert set(await codes(client, "classroom", type="classroom", building="D", limit=2)) <= {
        "D001",
        "D101",
        "D201",
        "D232",
    }
    assert len(await codes(client, "classroom", limit=2)) == 2
    assert await codes(client, "capin", type="classroom") == []
    assert await codes(client, "capin", building="Z") == []
    assert await codes(client, "qqqqqq") == []


@pytest.mark.parametrize("q", ["'; DROP TABLE locations; --", "%", "_", ":q", "a\x00b"])
async def test_strange_text_does_not_break_the_search(client, q):
    r = await client.get("/api/v1/locations/search", params={"q": q})
    assert r.status_code == 200, r.text


async def test_location_person_and_buildings(client, db):
    office = (await client.get("/api/v1/locations/search", params={"q": "D102"})).json()[0]
    assert (await client.get(f"/api/v1/locations/{office['locationId']}")).json() == office

    async with db.connect() as conn:
        person_id = await conn.scalar(text("SELECT id FROM people WHERE full_name = 'Çapın'"))
    person = (await client.get(f"/api/v1/people/{person_id}")).json()
    assert person["fullName"] == "Çapın"
    assert person["locationId"] == office["locationId"]
    assert person["officeHours"] == {"mon": "10:00-12:00"}

    buildings = (await client.get("/api/v1/buildings")).json()
    assert {"code": "D", "name": "D Block", "floors": [0, 1, 2]} in buildings
    floors = (await client.get("/api/v1/buildings/D/floors")).json()
    assert [f["floor"] for f in floors] == [0, 1, 2]
    assert floors[0]["widthM"] == 60.0


async def test_inactive_room_is_hidden(client, db):
    found = (await client.get("/api/v1/locations/search", params={"q": "D001"})).json()[0]
    async with db.begin() as conn:
        await conn.execute(text("UPDATE locations SET is_active = false WHERE code = 'D001'"))
    try:
        assert "D001" not in await codes(client, "d001")
        r = await client.get(f"/api/v1/locations/{found['locationId']}")
        assert r.status_code == 404
    finally:
        async with db.begin() as conn:
            await conn.execute(text("UPDATE locations SET is_active = true WHERE code = 'D001'"))
