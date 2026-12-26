"""IT-API-005: GET /buildings/{code}/nav-graph, the walking map the phone downloads (A-15).

Runs on the small fake D block (15 nodes, 16 edges). Skipped when there is no database.
"""

from sqlalchemy import text

from tests.test_campus_api_db import client, db  # noqa: F401  (pytest fixtures)

URL = "/api/v1/buildings/D/nav-graph"


async def test_the_walking_map_in_the_shape_the_app_uses(client):  # noqa: F811
    r = await client.get(URL)
    assert r.status_code == 200, r.text
    graph = r.json()
    assert graph["block"] == "D" and isinstance(graph["version"], int)
    assert len(graph["nodes"]) == 15 and len(graph["edges"]) == 16
    node = next(n for n in graph["nodes"] if n["id"] == "D0-C1")
    assert node == {
        "id": "D0-C1",
        "floor": 0,
        "x": 6.0,
        "y": 15.0,
        "kind": "corridor",
        "accessible": True,
        "room": "D001",
        "refCode": None,
    }
    # The database says "stair", the app says "stairs" (frontend/src/api/types.ts).
    assert {n["kind"] for n in graph["nodes"]} == {"corridor", "junction", "stairs", "elevator"}
    edge = next(e for e in graph["edges"] if {e["from"], e["to"]} == {"D0-C1", "D0-C2"})
    assert edge == {
        "from": edge["from"],
        "to": edge["to"],
        "kind": "walk",
        "weightM": 24.0,
        "accessible": True,
    }


async def test_etag_then_304_when_nothing_changed(client):  # noqa: F811
    first = await client.get(URL)
    etag = first.headers["etag"]
    assert etag.startswith('"') and first.headers["cache-control"] == "no-cache"

    again = await client.get(URL, headers={"If-None-Match": etag})
    assert again.status_code == 304 and again.content == b""
    assert again.headers["etag"] == etag
    # Browsers may send a weak tag or several tags.
    for sent in (f"W/{etag}", f'"old", {etag}'):
        assert (await client.get(URL, headers={"If-None-Match": sent})).status_code == 304
    assert (await client.get(URL, headers={"If-None-Match": '"old"'})).status_code == 200


async def test_a_restricted_area_is_never_in_the_public_map(client, db):  # noqa: F811
    before = await client.get(URL)
    async with db.begin() as conn:
        await conn.execute(
            text("UPDATE nav_nodes SET is_restricted = true WHERE ref_code = 'D0-C3'")
        )
        await conn.execute(
            text(
                "UPDATE nav_edges SET is_restricted = true WHERE from_node IN "
                "(SELECT id FROM nav_nodes WHERE ref_code IN ('D1-C1', 'D1-C2')) AND to_node IN "
                "(SELECT id FROM nav_nodes WHERE ref_code IN ('D1-C1', 'D1-C2'))"
            )
        )
    try:
        after = await client.get(URL)
        graph = after.json()
        assert "D0-C3" not in {n["id"] for n in graph["nodes"]}
        ends = {(e["from"], e["to"]) for e in graph["edges"]}
        assert not any("D0-C3" in pair for pair in ends)  # no line into the hidden point
        assert not any(set(pair) == {"D1-C1", "D1-C2"} for pair in ends)
        # The map changed, so the phone must download it again.
        assert after.headers["etag"] != before.headers["etag"]
        assert graph["version"] != before.json()["version"]
    finally:
        async with db.begin() as conn:
            await conn.execute(text("UPDATE nav_nodes SET is_restricted = false"))
            await conn.execute(text("UPDATE nav_edges SET is_restricted = false"))


async def test_unknown_building(client):  # noqa: F811
    r = await client.get("/api/v1/buildings/Z/nav-graph")
    assert r.status_code == 404
    assert r.json()["error"]["code"] == "NOT_FOUND"
