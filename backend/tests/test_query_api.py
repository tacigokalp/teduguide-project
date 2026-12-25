"""POST /query with a fake repository: no database needed, so CI runs these too.

The places and people are the made-up campus of tests/campus_data.py. The walking map is tiny:

Floor 1:   1 (door D101, x=10) --2-- 3 (corridor) --20-- 4 (corridor) --2-- 2 (door D102, x=30)
"""

import pytest
from fastapi.testclient import TestClient

from app.db.repository import get_repository
from app.main import app
from app.nlp import store as nlp_store
from app.routing import store as graph_store
from app.routing.graph import GraphEdge, GraphNode
from tests.campus_data import LOCATIONS, PEOPLE

ID = {loc.code: loc.id for loc in LOCATIONS}
DOORS = {ID["D101"]: ("D101", 1), ID["D102"]: ("D102", 2)}


class FakeRepository:
    index_loads = 0

    async def all_location_records(self):
        self.index_loads += 1
        return LOCATIONS

    async def all_person_records(self):
        return PEOPLE

    async def get_door(self, location_id):
        loc = next((x for x in LOCATIONS if x.id == location_id), None)
        if loc is None:
            return None
        return DOORS.get(location_id, (loc.code, None))  # only D101 and D102 are on the map

    async def all_nodes(self):
        return [
            GraphNode(1, "D", 1, 10, 8, "door"),
            GraphNode(2, "D", 1, 30, 8, "door"),
            GraphNode(3, "D", 1, 10, 10, "corridor"),
            GraphNode(4, "D", 1, 30, 10, "corridor"),
        ]

    async def all_edges(self):
        return [GraphEdge(1, 3, 2), GraphEdge(3, 4, 20), GraphEdge(4, 2, 2)]


@pytest.fixture
def repo():
    return FakeRepository()


@pytest.fixture
def client(repo):
    nlp_store.forget_nlp()
    graph_store.forget_graph()
    app.dependency_overrides[get_repository] = lambda: repo
    yield TestClient(app)
    app.dependency_overrides.clear()
    nlp_store.forget_nlp()
    graph_store.forget_graph()


def ask(client, text, **more):
    r = client.post("/api/v1/query", json={"text": text, **more})
    assert r.status_code == 200, r.text
    return r.json()


@pytest.mark.parametrize("text", ["Where is D102?", "D102 nerede", "d102"])
def test_a_room_with_a_route(client, text):
    answer = ask(client, text, origin={"locationId": ID["D101"]})
    assert answer["intent"] == "navigate"
    assert answer["verified"] is True
    assert [r["code"] for r in answer["results"]] == ["D102"]
    assert answer["answer"]["text"] and answer["answer"]["textTr"]
    steps = answer["route"]["steps"]
    assert steps[-1]["type"] == "arrive" and "D102" in steps[-1]["text"]
    assert answer["route"]["distanceM"] == 24


def test_without_origin_there_is_no_route(client):
    answer = ask(client, "D102 nerede")
    assert [r["code"] for r in answer["results"]] == ["D102"]
    assert answer["route"] is None


@pytest.mark.parametrize(
    "origin",
    [
        {"buildingCode": "D", "floor": 1, "x": 500, "y": 500},  # far from every corridor
        {"nodeId": 999},  # not on the map
        {"locationId": 999},  # no such room
        {"locationId": ID["D232"]},  # a room that is not on the walking map
    ],
)
def test_an_unknown_origin_still_gets_an_answer(client, origin):
    answer = ask(client, "D102 nerede", origin=origin)
    assert [r["code"] for r in answer["results"]] == ["D102"]
    assert answer["route"] is None


def test_a_position_on_the_map_works_as_origin(client):
    here = {"buildingCode": "D", "floor": 1, "x": 11, "y": 9}
    assert ask(client, "D102 nerede", origin=here)["route"] is not None


def test_two_places_with_one_name_ask_back(client):
    answer = ask(client, "kafeterya nerede", origin={"locationId": ID["D101"]})
    assert answer["clarification"] is not None
    assert len(answer["clarification"]["options"]) == 2
    assert answer["route"] is None


def test_a_goal_without_a_door_on_the_map_has_no_route(client):
    answer = ask(client, "D232 nerede", origin={"locationId": ID["D101"]})
    assert [r["code"] for r in answer["results"]] == ["D232"]
    assert answer["route"] is None


def test_a_person(client):
    answer = ask(client, "Aylin Demirtaş nerede")
    assert [r["code"] for r in answer["results"]] == ["D203"]


def test_nonsense_is_answered_not_crashed(client):
    answer = ask(client, "asdf qwer zxcv")
    assert answer["intent"] == "unknown"
    assert answer["verified"] is False
    assert answer["route"] is None


@pytest.mark.parametrize(
    "body",
    [
        {"text": ""},
        {"text": "x" * 301},
        {"text": "D102", "lang": "de"},
        {},
        {"text": "D102", "origin": {"nodeId": 1, "locationId": 2}},
    ],
)
def test_wrong_requests(client, body):
    r = client.post("/api/v1/query", json=body)
    assert r.status_code == 400
    assert r.json()["error"]["code"] == "VALIDATION_ERROR"


def test_the_index_is_built_only_once(client, repo):
    ask(client, "D102")
    ask(client, "D101")
    assert repo.index_loads == 1
