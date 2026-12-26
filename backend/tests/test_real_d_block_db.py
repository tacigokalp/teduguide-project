"""UT-DATA-001: the real D block in the database. Skipped when there is no database."""

import json

import pytest
from sqlalchemy import text

from app.db.seed import REAL_SEED_FILE, load_seed, run_seed
from app.nlp import store as nlp_store
from app.routing import store
from tests.nav_data import FILE as GRAPH_FILE
from tests.test_campus_api_db import client, db  # noqa: F401  (pytest fixtures)


@pytest.fixture
async def real(db):  # noqa: F811
    """The fake data is in the database (db fixture); replace it, and put it back afterwards."""
    data = load_seed(REAL_SEED_FILE)
    counts = await run_seed(db, data, replace=True)
    store.forget_graph()
    nlp_store.forget_nlp()
    yield data, counts
    async with db.begin() as conn:  # this is tedu_test (see conftest.py), never the real app
        await conn.execute(text("TRUNCATE buildings, people CASCADE"))
    await run_seed(db, load_seed())
    store.forget_graph()
    nlp_store.forget_nlp()


async def room_id(client, code: str) -> int:  # noqa: F811
    r = await client.get("/api/v1/locations/search", params={"q": code})
    assert r.json()[0]["code"] == code
    return r.json()[0]["locationId"]


async def ask(client, start: str, goal: str, accessible: bool = False) -> dict:  # noqa: F811
    body = {
        "from": {"locationId": await room_id(client, start)},
        "to": {"locationId": await room_id(client, goal)},
        "accessible": accessible,
    }
    r = await client.post("/api/v1/route", json=body)
    assert r.status_code == 200, r.text
    return r.json()


async def test_nothing_of_the_fake_data_is_left(real, db):  # noqa: F811
    data, counts = real
    assert counts["nav_nodes"] == len(data["nodes"])
    assert counts["nav_edges"] == len(data["edges"])
    assert counts["locations"] == len(data["locations"])
    assert counts["people"] == len(data["people"])
    assert await run_seed(db, data, replace=True) == counts  # again: the same


async def test_an_edge_that_left_the_file_is_deleted(real, db):  # noqa: F811
    data, counts = real
    smaller = {**data, "edges": data["edges"][1:]}
    assert (await run_seed(db, smaller, replace=True))["nav_edges"] == counts["nav_edges"] - 1


async def test_another_building_is_not_touched(real, db):  # noqa: F811
    data, counts = real
    other = {
        "building": {"code": "T", "name": "Test Block"},
        "floors": [{"level": 0, "label": "Ground floor"}],
        "nodes": [
            {"ref": "T0", "level": 0, "kind": "corridor", "x": 0, "y": 0, "accessible": True}
        ],
        "edges": [],
        "locations": [],
    }
    try:
        await run_seed(db, other, replace=True)
        after = await run_seed(db, data, replace=True)
        assert after["nav_nodes"] == counts["nav_nodes"] + 1
    finally:
        async with db.begin() as conn:
            await conn.execute(text("DELETE FROM buildings WHERE code = 'T'"))


async def test_d032_to_d232(real, client):  # noqa: F811
    route = await ask(client, "D032", "D232")
    assert route["floorsInvolved"] == [0, 1, 2]
    assert "stairs" in [s["type"] for s in route["steps"]]
    assert route["steps"][-1]["text"].startswith("You have arrived at D232")


async def test_d032_to_d232_step_free(real, client):  # noqa: F811
    types = [s["type"] for s in (await ask(client, "D032", "D232", accessible=True))["steps"]]
    assert "elevator" in types and "stairs" not in types


async def test_db014_to_db018(real, client):  # noqa: F811
    assert [s["textTr"] for s in (await ask(client, "DB014", "DB018"))["steps"]] == [
        "Sola dönün ve 23 m yürüyün",
        "DB018 konumuna vardınız. Solunuzda",
    ]


# A-09: "D013" (an office) and "D0-13" (the cafeteria) are different rooms. The dash must
# count, as in code_key() (#37); "A-B013" and "AB013" stay the same code.
@pytest.mark.parametrize(
    ("q", "first"),
    [
        ("D013", "D013"),
        ("D0-13", "D0-13"),
        ("d0 13", "D0-13"),
        ("D2-7", "D2-7"),
        ("D-2-7", "D-2-7"),
        ("D3-13.1", "D3-13.1"),
    ],
)
async def test_a_dash_makes_a_different_room(real, client, q, first):  # noqa: F811
    r = await client.get("/api/v1/locations/search", params={"q": q})
    assert r.status_code == 200, r.text
    assert r.json()[0]["code"] == first


# IT-API-005 (A-15): the walking map from the server is the same as the one built into the
# app (data/nav/D.json), so the app can switch to the server without any difference.
async def test_nav_graph_is_the_app_map(real, client):  # noqa: F811
    r = await client.get("/api/v1/buildings/D/nav-graph")
    assert r.status_code == 200, r.text
    served = r.json()
    app_map = json.loads(GRAPH_FILE.read_text(encoding="utf-8"))

    def node(n: dict) -> tuple:
        return (n["id"], n["floor"], n["x"], n["y"], n["kind"], n["accessible"], n["room"])

    def edge(e: dict) -> tuple:
        return (frozenset((e["from"], e["to"])), e["kind"], e["weightM"], e["accessible"])

    assert sorted(map(node, served["nodes"])) == sorted(map(node, app_map["nodes"]))
    assert sorted(map(edge, served["edges"]), key=str) == sorted(
        map(edge, app_map["edges"]), key=str
    )


# IT-API-008
@pytest.mark.parametrize("text", ["D232 nerede?", "Where is D232?", "d232"])
async def test_query_d232_from_d032(real, client, text):  # noqa: F811
    body = {"text": text, "origin": {"locationId": await room_id(client, "D032")}}
    r = await client.post("/api/v1/query", json=body)
    assert r.status_code == 200, r.text
    answer = r.json()
    assert answer["intent"] == "navigate" and answer["verified"] is True
    assert [x["code"] for x in answer["results"]] == ["D232"]
    assert answer["route"]["steps"][-1]["text"].startswith("You have arrived at D232")


def test_the_seed_file_has_the_newest_walking_map():
    """If this fails, somebody changed data/nav/D.json: run `python tools/export_seed.py`."""
    graph = json.loads(GRAPH_FILE.read_text(encoding="utf-8"))
    seed = load_seed(REAL_SEED_FILE)
    assert {(n["ref"], n["level"], n["x"], n["y"], n["accessible"]) for n in seed["nodes"]} == {
        (n["id"], n["floor"], n["x"], n["y"], n["accessible"]) for n in graph["nodes"]
    }
    assert {(e["a"], e["b"], e["kind"], e["weight_m"], e["accessible"]) for e in seed["edges"]} == {
        (e["from"], e["to"], e["kind"], e["weightM"], e["accessible"]) for e in graph["edges"]
    }
