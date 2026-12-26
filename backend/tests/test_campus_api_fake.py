"""The campus endpoints with a fake repository: no database needed, so CI runs these too."""

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from app.db.repository import get_repository
from app.main import app
from app.schemas.campus import BuildingOut, FloorOut, LocationOut, PersonOut

ROOM = LocationOut(
    locationId=1,
    code="D232",
    name="Classroom D232",
    type="classroom",
    building="D",
    floor=2,
    x=14.2,
    y=7.9,
    accessible=True,
)
PERSON = PersonOut(
    personId=7,
    fullName="Çapın",
    title="Prof.",
    role=None,
    department=None,
    faculty=None,
    email=None,
    officeHours=None,
    locationId=1,
)


class FakeRepository:
    def __init__(self) -> None:
        self.searched: list[tuple] = []

    async def search(self, folded, type, building, limit, key=""):
        self.searched.append((folded, type, building, limit))
        return [ROOM]

    async def get_location(self, location_id):
        return ROOM if location_id == 1 else None

    async def get_person(self, person_id):
        return PERSON if person_id == 7 else None

    async def list_buildings(self):
        return [BuildingOut(code="D", name="D Block", floors=[0, 1])]

    async def get_floors(self, code):
        if code != "D":
            return None
        return [FloorOut(floor=0, svgUrl=None, widthM=60.0, heightM=30.0)]


@pytest.fixture
def repo() -> Iterator[FakeRepository]:
    fake = FakeRepository()
    app.dependency_overrides[get_repository] = lambda: fake
    yield fake
    app.dependency_overrides.clear()


client = TestClient(app)


def test_search_folds_the_text_and_passes_the_filters(repo):
    r = client.get(
        "/api/v1/locations/search",
        params={"q": "ÇAPIN!", "type": "office", "building": "D", "limit": 3},
    )
    assert r.status_code == 200
    assert repo.searched == [("capin", "office", "D", 3)]
    assert set(r.json()[0]) == {
        "locationId",
        "code",
        "name",
        "type",
        "building",
        "floor",
        "x",
        "y",
        "accessible",
    }


def test_only_punctuation_gives_empty_list(repo):
    assert client.get("/api/v1/locations/search", params={"q": "?!"}).json() == []
    assert repo.searched == []


@pytest.mark.parametrize(
    "url",
    [
        "/api/v1/locations/search",
        "/api/v1/locations/search?q=",
        "/api/v1/locations/search?q=" + "a" * 101,
        "/api/v1/locations/search?q=a&limit=0",
        "/api/v1/locations/search?q=a&limit=51",
        "/api/v1/locations/abc",
        "/api/v1/locations/0",
        "/api/v1/people/99999999999",
    ],
)
def test_wrong_request_is_400(repo, url):
    r = client.get(url)
    assert r.status_code == 400
    assert r.json()["error"]["code"] == "VALIDATION_ERROR"


@pytest.mark.parametrize(
    "url",
    [
        "/api/v1/locations/2",
        "/api/v1/people/8",
        "/api/v1/buildings/Z/floors",
    ],
)
def test_unknown_thing_is_404(repo, url):
    r = client.get(url)
    assert r.status_code == 404
    assert r.json()["error"]["code"] == "NOT_FOUND"


def test_get_one_and_lists(repo):
    assert client.get("/api/v1/locations/1").json()["code"] == "D232"
    assert client.get("/api/v1/people/7").json()["fullName"] == "Çapın"
    assert client.get("/api/v1/buildings").json() == [
        {"code": "D", "name": "D Block", "floors": [0, 1]}
    ]
    assert client.get("/api/v1/buildings/D/floors").json() == [
        {"floor": 0, "svgUrl": None, "widthM": 60.0, "heightM": 30.0}
    ]
