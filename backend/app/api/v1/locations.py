"""Rooms, people and buildings (docs/api-contract.md sections 2.2 and 2.5)."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Query

from app.core.text import fold_tr
from app.db.repository import CampusRepository, get_repository
from app.nlp.normalizer import code_key
from app.schemas.campus import BuildingOut, FloorOut, LocationOut, PersonOut

router = APIRouter()

Repo = Annotated[CampusRepository, Depends(get_repository)]
# Ids are 32-bit numbers in the database; a bigger number is a wrong request, not a crash.
Id = Annotated[int, Path(ge=1, le=2_147_483_647)]


# Must stay above /locations/{location_id}, otherwise "search" is read as an id.
@router.get("/locations/search", response_model=list[LocationOut])
async def search_locations(
    repo: Repo,
    q: Annotated[str, Query(min_length=1, max_length=100)],
    type: str | None = None,
    building: str | None = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 10,
) -> list[LocationOut]:
    folded = fold_tr(q)
    if not folded:  # the user typed only punctuation
        return []
    return await repo.search(folded, type, building, limit, key=code_key(q))


@router.get("/locations/{location_id}", response_model=LocationOut)
async def get_location(location_id: Id, repo: Repo) -> LocationOut:
    location = await repo.get_location(location_id)
    if location is None:
        raise HTTPException(404, "Location not found.")
    return location


@router.get("/people/{person_id}", response_model=PersonOut)
async def get_person(person_id: Id, repo: Repo) -> PersonOut:
    person = await repo.get_person(person_id)
    if person is None:
        raise HTTPException(404, "Person not found.")
    return person


@router.get("/buildings", response_model=list[BuildingOut])
async def list_buildings(repo: Repo) -> list[BuildingOut]:
    return await repo.list_buildings()


@router.get("/buildings/{code}/floors", response_model=list[FloorOut])
async def get_floors(code: str, repo: Repo) -> list[FloorOut]:
    floors = await repo.get_floors(code)
    if floors is None:
        raise HTTPException(404, "Building not found.")
    return floors
