"""UT-POS-006: a worse WiFi map is refused, a better one becomes active (A-20).

Only the made-up map of the app's parity test is used, never the real survey.
"""

import copy
import json

import pytest
from sqlalchemy import text

from app.api.v1 import health
from app.core.tokens import make_access_token
from app.db.admins import save_admin
from app.positioning.registry import WorseMap, publish_radio_map, why_worse
from tests.test_admin_edit_db import SECRET, AsyncSession, client, db, value  # noqa: F401
from tests.test_radio_map_db import FIXTURE

URL = "/api/v1/admin/recalibrate?public=true"
MAP_URL = "/api/v1/buildings/D/radio-map"
GOOD = {"floorAcc": 0.98, "medianM": 3.0, "p90M": 5.0}


def a_map(sigma=4.0, **metrics):
    """A made-up map. Another `sigma` makes another map."""
    made_up = json.loads(FIXTURE.read_text(encoding="utf-8"))["map"]
    return {**made_up, "building": "D", "sigmaN": sigma, "metrics": {**GOOD, **metrics}}


# ------------------------------------------------------------------ the rule


@pytest.mark.parametrize(
    ("new", "refused"),
    [
        ({}, False),  # the same numbers
        ({"floorAcc": 0.96}, False),  # exactly 2 points lower
        ({"floorAcc": 0.959}, True),
        ({"medianM": 3.3}, False),  # exactly 10% more
        ({"medianM": 3.31}, True),
        ({"floorAcc": 1.0, "medianM": 3.31}, True),  # one good number does not save the other
        ({"floorAcc": 0.99, "medianM": 2.5}, False),
    ],
)
def test_the_limits(new, refused):
    assert (why_worse(GOOD, {**GOOD, **new}) is not None) == refused


def test_nothing_to_compare_with():
    assert why_worse(None, GOOD) is None
    assert why_worse(GOOD, None) is not None  # no numbers: refuse, do not guess


# ------------------------------------------------------------------ the endpoint


@pytest.fixture
async def boss(client, db):  # noqa: F811
    """The client, logged in with the role admin. No WiFi maps before and after."""

    async def clean():
        async with db.begin() as conn:
            await conn.execute(text("DELETE FROM radio_map_versions"))
            await conn.execute(text("DELETE FROM admin_actions"))
            await conn.execute(text("DELETE FROM admin_users WHERE username = 't-boss'"))

    await clean()
    async with AsyncSession(db) as session:
        await save_admin(session, "t-boss", "blue-table-43", "admin")
    me = await value(db, "SELECT id FROM admin_users WHERE username = 't-boss'")
    client.headers["Authorization"] = f"Bearer {make_access_token(me, SECRET)}"
    yield client
    await clean()


async def active_versions(db):  # noqa: F811
    async with db.connect() as conn:
        rows = await conn.execute(text("SELECT version FROM radio_map_versions WHERE is_active"))
        return list(rows.scalars())


async def test_worse_is_refused_and_better_becomes_active(boss, db):  # noqa: F811
    first = await boss.post(URL, json=a_map())
    assert first.status_code == 200, first.text
    assert first.json()["previousVersion"] is None
    old = first.json()["version"]
    etag = (await boss.get(MAP_URL)).headers["etag"]

    worse = await boss.post(URL, json=a_map(5.0, medianM=4.0))
    assert worse.status_code == 409
    assert worse.json()["error"]["code"] == "WORSE_RADIO_MAP"
    assert await active_versions(db) == [old]
    # The phone keeps the map it has.
    assert (await boss.get(MAP_URL, headers={"If-None-Match": etag})).status_code == 304

    better = await boss.post(URL, json=a_map(6.0, medianM=2.5))
    assert better.status_code == 200, better.text
    assert better.json()["previousVersion"] == old
    assert await active_versions(db) == [better.json()["version"]]
    fresh = await boss.get(MAP_URL, headers={"If-None-Match": etag})
    assert fresh.status_code == 200 and fresh.json()["sigmaN"] == 6.0


async def test_every_publish_is_in_the_audit_log(boss, db):  # noqa: F811
    await boss.post(URL, json=a_map())
    await boss.post(URL, json=a_map())  # the same map again: no change, no row
    await boss.post(URL, json=a_map(5.0, medianM=4.0))  # refused: no row
    await boss.post(f"{URL}&force=true", json=a_map(5.0, medianM=4.0))
    rows = (await boss.get("/api/v1/admin/audit")).json()
    assert [r["action"] for r in rows] == ["publish", "publish"]
    newest = rows[0]
    assert newest["adminId"] == "t-boss" and newest["table"] == "radio_map_versions"
    assert newest["diff"]["before"]["metrics"] == GOOD
    assert newest["diff"]["after"]["metrics"]["medianM"] == 4.0
    assert newest["diff"]["after"]["force"] is True


async def test_an_old_map_can_come_back(boss, db):  # noqa: F811
    old = (await boss.post(URL, json=a_map())).json()["version"]
    await boss.post(URL, json=a_map(5.0))
    back = await boss.post(URL, json=a_map())
    assert back.json()["version"] == old
    assert await active_versions(db) == [old]
    assert await value(db, "SELECT count(*) FROM radio_map_versions") == 2


async def test_only_the_role_admin(client, db):  # noqa: F811
    assert (await client.post(URL, json=a_map())).status_code == 403  # an editor
    client.headers.pop("Authorization")
    assert (await client.post(URL, json=a_map())).status_code == 401


async def test_you_must_say_that_the_map_becomes_public(boss, db):  # noqa: F811
    r = await boss.post("/api/v1/admin/recalibrate", json=a_map())
    assert r.status_code == 400
    assert await active_versions(db) == []


def _short_point(m):
    m["floors"][0]["points"][0]["v"].pop()


def _wrong_ap(m):
    m["floors"][0]["aps"][0] = 999


@pytest.mark.parametrize(
    "spoil",
    [
        _short_point,
        _wrong_ap,
        lambda m: m.pop("metrics"),
        lambda m: m.pop("floors"),
        lambda m: m.update(lengthM=0),
        lambda m: m.update(method="knn"),
        lambda m: m["floors"].append(copy.deepcopy(m["floors"][0])),
    ],
)
async def test_a_broken_map_never_gets_in(boss, db, spoil):  # noqa: F811
    broken = a_map()
    spoil(broken)
    r = await boss.post(URL, json=broken)
    assert r.status_code == 400, r.text
    assert await active_versions(db) == []


async def test_unknown_building(boss):
    assert (await boss.post(URL, json={**a_map(), "building": "Z"})).status_code == 404


async def test_the_script_uses_the_same_gate(boss, db):  # noqa: F811
    good = await publish_radio_map(db, "D", a_map())
    with pytest.raises(WorseMap):
        await publish_radio_map(db, "D", a_map(5.0, floorAcc=0.5))
    assert await active_versions(db) == [good]


# ------------------------------------------------------------------ health


async def test_health_says_if_the_map_is_missing(boss):
    before = (await boss.get("/api/v1/health")).json()
    assert before["status"] == "ok" and before["radioMap"] == "missing"
    await boss.post(URL, json=a_map())
    assert (await boss.get("/api/v1/health")).json()["radioMap"] == "ok"


async def test_health_answers_without_the_database(monkeypatch):
    def broken():
        raise OSError("no database")

    monkeypatch.setattr(health, "get_engine", broken)
    assert await health.radio_map_state() == "unknown"
