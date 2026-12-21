"""POST /route with a fake repository: no database needed, so CI runs these too.

Floor 1:  1 (door D101) --10-- 2 (corridor) --10-- 3 (door D102)      9 (door, not connected)
                               |
                             stairs, no lift
                               |
Floor 2:                       4 (stairs) --10-- 5 (door D201)
"""

import pytest
from fastapi.testclient import TestClient

from app.db.repository import get_repository
from app.main import app
from app.routing import store
from app.routing.graph import GraphEdge, GraphNode

DOORS = {
    101: ("D101", 1),
    102: ("D102", 3),
    201: ("D201", 5),
    109: ("D109", 9),
    300: ("D300", None),
}


class FakeRepository:
    loads = 0

    async def all_nodes(self):
        self.loads += 1
        return [
            GraphNode(1, "D", 1, 0, 0, "door"),
            GraphNode(2, "D", 1, 10, 0, "corridor"),
            GraphNode(3, "D", 1, 20, 0, "door"),
            GraphNode(4, "D", 2, 10, 0, "stair", accessible=False),
            GraphNode(5, "D", 2, 20, 0, "door"),
            GraphNode(6, "D", 1, 10, 3, "stair", accessible=False),
            GraphNode(9, "D", 1, 90, 0, "door"),
        ]

    async def all_edges(self):
        return [
            GraphEdge(1, 2, 10),
            GraphEdge(2, 3, 10),
            GraphEdge(2, 6, 3),
            GraphEdge(6, 4, 5, kind="stairs", accessible=False, floors_spanned=1),
            GraphEdge(4, 5, 10),
        ]

    async def get_door(self, location_id):
        return DOORS.get(location_id)


@pytest.fixture
def repo():
    return FakeRepository()


@pytest.fixture
def client(repo):
    store.forget_graph()
    app.dependency_overrides[get_repository] = lambda: repo
    yield TestClient(app)
    app.dependency_overrides.clear()
    store.forget_graph()


def ask(client, start, to=102, **more):
    body = {"from": start, "to": {"locationId": to}, **more}
    return client.post("/api/v1/route", json=body)


def error_code(response) -> str:
    return response.json()["error"]["code"]


@pytest.mark.parametrize(
    "start",
    [
        {"locationId": 101},
        {"nodeId": 1},
        {"buildingCode": "D", "floor": 1, "x": 1.5, "y": 0.5},
    ],
)
def test_the_three_ways_to_say_where_you_are(client, start):
    r = ask(client, start)
    assert r.status_code == 200, r.text
    assert r.json() == {
        "distanceM": 20.0,
        "etaSec": 17,
        "floorsInvolved": [1],
        "accessible": False,
        "steps": [
            {
                "index": 0,
                "type": "walk",
                "text": "Walk 20 m",
                "textTr": "20 m yürüyün",
                "distanceM": 20.0,
                "floor": 1,
                "turn": None,
                "polyline": [[0, 0], [10, 0], [20, 0]],
            },
            {
                "index": 1,
                "type": "arrive",
                "text": "You have arrived at D102",
                "textTr": "D102 konumuna vardınız",
                "distanceM": 0.0,
                "floor": 1,
                "turn": None,
                "polyline": [[20, 0]],
            },
        ],
    }


def test_no_accessible_route_offers_the_normal_one(client):
    r = ask(client, {"locationId": 101}, to=201, accessible=True)
    assert r.status_code == 409
    assert error_code(r) == "NO_ACCESSIBLE_ROUTE"
    alternative = r.json()["error"]["details"]["alternative"]
    assert "stairs" in [s["type"] for s in alternative["steps"]]
    assert alternative["accessible"] is False


def test_accessible_mode_does_not_start_on_the_stairs(client):
    # The stairs (node 6) are closest, but a step-free route must start in the corridor.
    here = {"buildingCode": "D", "floor": 1, "x": 10, "y": 2.5}
    r = ask(client, here, accessible=True)
    assert r.status_code == 200, r.text
    assert r.json()["steps"][0]["polyline"][0] == [10, 0]


@pytest.mark.parametrize(
    ("start", "to", "status", "code"),
    [
        ({"locationId": 101}, 999, 404, "NOT_FOUND"),
        ({"locationId": 999}, 102, 404, "NOT_FOUND"),
        ({"locationId": 101}, 300, 404, "ROUTE_NOT_FOUND"),  # the room has no door on the map
        ({"locationId": 101}, 109, 404, "ROUTE_NOT_FOUND"),  # not connected
        ({"nodeId": 12345}, 102, 404, "ROUTE_NOT_FOUND"),
        ({"buildingCode": "D", "floor": 1, "x": 50, "y": 50}, 102, 422, "POSITION_OFF_GRAPH"),
        ({"buildingCode": "A", "floor": 1, "x": 0, "y": 0}, 102, 422, "POSITION_OFF_GRAPH"),
        (None, 102, 400, "VALIDATION_ERROR"),
        ({}, 102, 400, "VALIDATION_ERROR"),
        ({"nodeId": 1, "locationId": 101}, 102, 400, "VALIDATION_ERROR"),
        ({"nodeId": 99999999999}, 102, 400, "VALIDATION_ERROR"),
        ({"buildingCode": "D", "floor": 1, "x": "left"}, 102, 400, "VALIDATION_ERROR"),
    ],
)
def test_errors(client, start, to, status, code):
    r = ask(client, start, to)
    assert (r.status_code, error_code(r)) == (status, code)


def test_the_error_does_not_repeat_the_position(client):
    r = ask(client, {"buildingCode": "D", "floor": 1, "x": 543.21, "y": 1})
    assert "543" not in r.text


def test_the_map_is_read_from_the_database_only_once(client, repo):
    ask(client, {"nodeId": 1})
    ask(client, {"nodeId": 1})
    assert repo.loads == 1
    store.forget_graph()
    ask(client, {"nodeId": 1})
    assert repo.loads == 2
