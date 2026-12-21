"""IT-API-004 and PT-LAT-001: /route on the real seeded database. Skipped without a database."""

import time

import pytest

from app.routing import store
from tests.test_campus_api_db import client, db  # noqa: F401  (pytest fixtures)


@pytest.fixture(autouse=True)
def fresh_map():
    store.forget_graph()
    yield
    store.forget_graph()


async def room(client, code: str) -> dict:  # noqa: F811
    r = await client.get("/api/v1/locations/search", params={"q": code})
    return {"locationId": r.json()[0]["locationId"]}


# IT-API-004
@pytest.mark.parametrize(
    ("accessible", "used", "not_used"),
    [(False, "stairs", "elevator"), (True, "elevator", "stairs")],
)
async def test_route_between_two_seeded_rooms(client, accessible, used, not_used):  # noqa: F811
    body = {
        "from": await room(client, "D001"),
        "to": await room(client, "D203"),
        "accessible": accessible,
    }
    r = await client.post("/api/v1/route", json=body)
    assert r.status_code == 200, r.text
    types = [s["type"] for s in r.json()["steps"]]
    assert used in types and not_used not in types
    assert types[-1] == "arrive"


# PT-LAT-001
async def test_route_takes_less_than_500_ms(client):  # noqa: F811
    body = {"from": await room(client, "D001"), "to": await room(client, "D203")}
    for _ in range(3):  # the first one also reads the map from the database
        start = time.perf_counter()
        r = await client.post("/api/v1/route", json=body)
        assert r.status_code == 200
        assert time.perf_counter() - start < 0.5
