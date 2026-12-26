"""IT-API-006: GET /buildings/{code}/radio-map, the WiFi map the phone downloads (A-15).

Uses the parity fixture of the app: a made-up map with made-up WiFi ids (02:ab:cd:...),
never the real survey. Skipped when there is no database.
"""

import json
from pathlib import Path

import pytest
from sqlalchemy import text

from app.positioning.registry import publish_radio_map
from tests.test_campus_api_db import client, db  # noqa: F401  (pytest fixtures)

URL = "/api/v1/buildings/D/radio-map"
FIXTURE = (
    Path(__file__).resolve().parents[2]
    / "frontend/src/services/positioning/__fixtures__/gp-parity.json"
)


@pytest.fixture
def made_up_map() -> dict:
    return json.loads(FIXTURE.read_text(encoding="utf-8"))["map"]


@pytest.fixture
async def clean(db):  # noqa: F811
    async with db.begin() as conn:
        await conn.execute(text("DELETE FROM radio_map_versions"))
    yield
    async with db.begin() as conn:
        await conn.execute(text("DELETE FROM radio_map_versions"))


async def test_no_wifi_map_yet(client, clean):  # noqa: F811
    r = await client.get(URL)
    assert r.status_code == 404
    assert "WiFi map" in r.json()["error"]["message"]


async def test_the_active_map_then_304(client, db, clean, made_up_map):  # noqa: F811
    version = await publish_radio_map(db, "D", made_up_map)
    r = await client.get(URL)
    assert r.status_code == 200, r.text
    served = r.json()
    assert served["aps"] == made_up_map["aps"] and served["floors"] == made_up_map["floors"]
    assert served["version"] == version and served["building"] == "D"
    etag = r.headers["etag"]
    assert r.headers["cache-control"] == "no-cache"

    again = await client.get(URL, headers={"If-None-Match": etag})
    assert again.status_code == 304 and again.content == b""


async def test_a_new_version_replaces_the_old_one(client, db, clean, made_up_map):  # noqa: F811
    first = await publish_radio_map(db, "D", made_up_map)
    old_etag = (await client.get(URL)).headers["etag"]
    changed = {**made_up_map, "sigmaN": made_up_map["sigmaN"] + 1}
    second = await publish_radio_map(db, "D", changed)
    assert second != first

    r = await client.get(URL)
    assert r.json()["version"] == second and r.json()["sigmaN"] == changed["sigmaN"]
    assert r.headers["etag"] != old_etag  # the phone downloads the new map
    async with db.connect() as conn:
        active = await conn.scalar(text("SELECT count(*) FROM radio_map_versions WHERE is_active"))
        kept = await conn.scalar(text("SELECT count(*) FROM radio_map_versions"))
    assert active == 1 and kept == 2  # the old one is kept, so it can come back later (A-20)


async def test_publishing_the_same_map_twice_changes_nothing(db, clean, made_up_map):  # noqa: F811
    assert await publish_radio_map(db, "D", made_up_map) == await publish_radio_map(
        db, "D", made_up_map
    )
    async with db.connect() as conn:
        assert await conn.scalar(text("SELECT count(*) FROM radio_map_versions")) == 1


async def test_unknown_building(client, db, clean, made_up_map):  # noqa: F811
    assert (await client.get("/api/v1/buildings/Z/radio-map")).status_code == 404
    with pytest.raises(ValueError):
        await publish_radio_map(db, "Z", made_up_map)
