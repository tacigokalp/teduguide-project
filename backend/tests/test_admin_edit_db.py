"""IT-API-007: an admin edits rooms, people and hours, against the database (A-18)."""

import asyncio

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from app.api.v1 import admin as admin_api
from app.core.config import get_settings
from app.core.tokens import make_access_token
from app.db import campus_edit
from app.db.admins import save_admin
from app.db.seed import load_seed, run_seed
from app.db.session import get_engine
from app.main import app
from app.nlp import store

SECRET = "a-long-secret-that-is-only-for-the-tests"
API = "/api/v1"


async def clean(eng):
    """The made-up D block as it was, and no test accounts or test rooms."""
    async with eng.begin() as conn:
        await conn.execute(text("DELETE FROM admin_actions"))
        await conn.execute(text("DELETE FROM admin_users WHERE username = 't-editor'"))
        await conn.execute(text("DELETE FROM locations WHERE code LIKE 'T-%'"))
        await conn.execute(text("UPDATE locations SET is_active = true, opening_hours = NULL"))
        await conn.execute(
            text("UPDATE people SET full_name = 'Çapın' WHERE full_name = 'Çapın Yeni'")
        )
    await run_seed(eng, load_seed())


@pytest.fixture
async def db(monkeypatch):
    monkeypatch.setattr(get_settings(), "jwt_secret", SECRET)
    admin_api.tries_per_address.tries.clear()
    eng = create_async_engine(get_settings().database_url)
    try:
        await clean(eng)
    except (OSError, SQLAlchemyError):
        await eng.dispose()
        pytest.skip("database with tables not available")
    async with AsyncSession(eng) as session:
        await save_admin(session, "t-editor", "blue-table-42", "editor")
    store.forget_nlp()
    yield eng
    await clean(eng)
    store.forget_nlp()
    await eng.dispose()


async def value(db, sql, **params):
    async with db.connect() as conn:
        return await conn.scalar(text(sql), params)


@pytest.fixture
async def client(db):
    me = await value(db, "SELECT id FROM admin_users WHERE username = 't-editor'")
    headers = {"Authorization": f"Bearer {make_access_token(me, SECRET)}"}
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test", headers=headers
    ) as c:
        yield c
    # Each test has its own event loop, so the app's cached connections must not be reused.
    await get_engine().dispose()
    get_engine.cache_clear()


async def room_id(db, code="D232"):
    return await value(db, "SELECT id FROM locations WHERE code = :c", c=code)


async def person_id(db):
    return await value(db, "SELECT id FROM people WHERE full_name = 'Çapın'")


async def actions(db):
    async with db.connect() as conn:
        rows = await conn.execute(
            text("SELECT action, table_name, record_id, diff FROM admin_actions ORDER BY id")
        )
        return [tuple(r) for r in rows]


async def search(client, q):
    return (await client.get(f"{API}/locations/search", params={"q": q})).json()


async def ask(client, question):
    body = {"text": question, "lang": "en", "accessible": False, "origin": None}
    r = await client.post(f"{API}/query", json=body)
    assert r.status_code == 200, r.text
    return r.json()


# IT-API-007
async def test_renamed_room_is_found_at_once_and_logged(client, db):
    room = await room_id(db)
    old_name = (await search(client, "D232"))[0]["name"]
    await ask(client, "where is d232")  # now the language chain has its own copy of the names

    r = await client.put(
        f"{API}/admin/locations/{room}",
        json={"name": "Robotics Workshop", "nameTr": "Robotik Atölyesi"},
    )
    assert r.status_code == 200, r.text
    assert (r.json()["name"], r.json()["code"]) == ("Robotics Workshop", "D232")

    assert (await search(client, "robotics"))[0]["code"] == "D232"
    assert (await search(client, "robotik atolyesi"))[0]["code"] == "D232"
    answer = await ask(client, "where is the robotics workshop")
    assert [x["code"] for x in answer["results"]] == ["D232"]

    [(action, table, record, diff)] = await actions(db)
    assert (action, table, record) == ("update", "locations", room)
    assert diff["before"]["name"] == old_name
    assert diff["after"] == {"name": "Robotics Workshop", "nameTr": "Robotik Atölyesi"}


async def test_nothing_is_saved_when_the_audit_row_fails(client, db, monkeypatch):
    """The change and its audit row are one transaction."""

    def broken(session, *_):
        session.add(campus_edit.AdminAction(action=None))  # the database refuses this row

    monkeypatch.setattr(campus_edit, "_log", broken)
    room = await room_id(db)
    with pytest.raises(SQLAlchemyError):
        await client.put(f"{API}/admin/locations/{room}", json={"name": "Half saved"})
    assert await value(db, "SELECT name FROM locations WHERE id = :i", i=room) != "Half saved"


async def test_saving_without_a_change_is_not_logged(client, db):
    room = await room_id(db)
    name = await value(db, "SELECT name FROM locations WHERE id = :i", i=room)
    r = await client.put(f"{API}/admin/locations/{room}", json={"name": name})
    assert r.status_code == 200
    assert await actions(db) == []


@pytest.mark.parametrize(
    "body",
    [
        {"name": ""},
        {"name": "   "},
        {"name": None},
        {"name": "a\x00b"},
        {"type": "castle"},
        {"accessible": None},
        {"code": "D999"},  # belongs to the map data
        {"nmae": "typo"},
    ],
)
async def test_bad_room_edit_is_refused(client, db, body):
    r = await client.put(f"{API}/admin/locations/{await room_id(db)}", json=body)
    assert r.status_code == 400
    assert r.json()["error"]["code"] == "VALIDATION_ERROR"
    assert await actions(db) == []


# D4 scenario 4: a professor moves to another room
async def test_person_moves_to_another_room(client, db):
    assert (await search(client, "capin"))[0]["code"] == "D102"
    await ask(client, "where is prof çapın")
    r = await client.put(f"{API}/admin/people/{await person_id(db)}", json={"room": "d 203"})
    assert r.status_code == 200, r.text
    assert r.json()["room"] == "D203"
    assert r.json()["title"] == "Prof."  # what was not sent stays
    assert (await search(client, "capin"))[0]["code"] == "D203"
    assert [x["code"] for x in (await ask(client, "where is prof çapın"))["results"]] == ["D203"]
    [(action, table, _, diff)] = await actions(db)
    assert (action, table) == ("update", "people")
    assert diff == {"before": {"room": "D102"}, "after": {"room": "D203"}}


async def test_person_gets_a_new_name_or_no_room(client, db):
    url = f"{API}/admin/people/{await person_id(db)}"
    r = await client.put(url, json={"fullName": "Çapın Yeni"})
    assert r.json()["fullName"] == "Çapın Yeni"
    assert (await search(client, "capin yeni"))[0]["code"] == "D102"
    r = await client.put(url, json={"room": None})
    assert (r.json()["room"], r.json()["locationId"]) == (None, None)


async def test_unknown_room_for_a_person_is_refused(client, db):
    r = await client.put(f"{API}/admin/people/{await person_id(db)}", json={"room": "D999"})
    assert r.status_code == 404
    assert "D999" in r.json()["error"]["message"]
    assert (await search(client, "capin"))[0]["code"] == "D102"


async def test_opening_hours_are_saved_and_cleared(client, db):
    url = f"{API}/admin/hours/{await room_id(db, 'D-LIB')}"
    hours = {"mon": "08:30-22:00", "sun": "closed"}
    r = await client.put(url, json=hours)
    assert r.status_code == 200, r.text
    assert r.json()["openingHours"] == hours
    r = await client.put(url, json={})
    assert r.json()["openingHours"] is None
    assert len(await actions(db)) == 2


@pytest.mark.parametrize(
    "hours",
    [
        {"Mon-Fri": "08:30-22:00"},
        {"mon": "8 to 10"},
        {"mon": "22:00-08:00"},
        {"weekly": "always"},
        {"weekly": {"mon": "08:00-09:00"}, "tue": "08:00-09:00"},
        {"mon": "08:00-09:00", "exceptions": [{"date": "tomorrow", "closed": True}]},
        {"exceptions": [{"date": "2026-12-25"}]},
        ["mon"],
    ],
)
async def test_unreadable_hours_are_refused(client, db, hours):
    r = await client.put(f"{API}/admin/hours/{await room_id(db, 'D-LIB')}", json=hours)
    assert r.status_code == 400


@pytest.mark.parametrize(
    "hours",
    [
        {"weekly": {"Monday": [["08:30", "12:00"], ["13:00", "17:00"]]}},
        {"mon": "08:30-22:00", "exceptions": [{"date": "2026-12-25", "closed": True}]},
    ],
)
async def test_other_readable_hours_are_accepted(client, db, hours):
    r = await client.put(f"{API}/admin/hours/{await room_id(db, 'D-LIB')}", json=hours)
    assert r.status_code == 200, r.text


NEW = {"code": "t-900", "name": "Quiet Room", "type": "facility", "building": "D", "floor": 1}


async def test_room_is_added_deleted_and_comes_back(client, db):
    r = await client.post(f"{API}/admin/locations", json={**NEW, "x": 5.0, "y": 6.0})
    assert r.status_code == 201, r.text
    room = r.json()
    assert (room["code"], room["floor"], room["x"]) == ("T-900", 1, 5.0)
    assert (await search(client, "quiet room"))[0]["code"] == "T-900"

    again = await client.post(f"{API}/admin/locations", json=NEW)
    assert again.status_code == 409

    url = f"{API}/admin/locations/{room['locationId']}"
    assert (await client.delete(url)).status_code == 204
    assert "T-900" not in [x["code"] for x in await search(client, "quiet room")]
    assert (await client.delete(url)).status_code == 404
    assert (await client.put(url, json={"name": "x"})).status_code == 404

    back = await client.post(f"{API}/admin/locations", json={**NEW, "name": "Calm Room"})
    assert back.status_code == 201
    assert (back.json()["locationId"], back.json()["name"]) == (room["locationId"], "Calm Room")
    assert [a[0] for a in await actions(db)] == ["create", "delete", "create"]


@pytest.mark.parametrize(
    "change, status",
    [({"floor": 40}, 404), ({"building": "Z"}, 404), ({"x": 1.0}, 400), ({"code": "?"}, 400)],
)
async def test_bad_new_room_is_refused(client, change, status):
    r = await client.post(f"{API}/admin/locations", json={**NEW, **change})
    assert r.status_code == status


async def test_lists_have_what_the_admin_screens_need(client):
    rooms = (await client.get(f"{API}/admin/locations")).json()
    lib = next(r for r in rooms if r["code"] == "D-LIB")
    assert {"nameTr", "openingHours", "locationId", "floor"} <= set(lib)
    people = (await client.get(f"{API}/admin/people")).json()
    assert next(p for p in people if p["fullName"] == "Çapın")["room"] == "D102"


async def test_old_names_are_not_kept_when_an_edit_comes_in_between():
    """A question reads the rooms while an admin saves: that old copy must not stay."""
    reading, go_on = asyncio.Event(), asyncio.Event()

    class SlowRepo:
        async def all_location_records(self):
            reading.set()
            await go_on.wait()
            return [campus_record()]

        async def all_person_records(self):
            return []

    store.forget_nlp()
    task = asyncio.create_task(store.get_nlp(SlowRepo()))
    await reading.wait()
    store.forget_nlp()  # the admin saved
    go_on.set()
    await task
    assert store._service is None


def campus_record():
    from app.nlp.index import LocationRecord

    return LocationRecord(code="D232", name="Old name", name_tr=None, type="classroom", id=1)
