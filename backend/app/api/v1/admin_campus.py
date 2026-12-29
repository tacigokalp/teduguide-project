"""Admin: edit rooms, people and opening hours (A-18, docs/api-contract.md section 2.6).

After every change the language chain forgets its copy of the rooms and people, so the next
question already uses the new data. The search reads the database each time. The walking map
does not change here (a name or an office is not part of it), so it is not loaded again.
"""

from fastapi import APIRouter, Depends, HTTPException

from app.api.v1.admin import CurrentAdmin, Session, require_role
from app.api.v1.locations import Id
from app.db import campus_edit
from app.db.campus_edit import AlreadyThere, NotFound
from app.nlp.store import forget_nlp
from app.schemas.admin import (
    AdminLocationOut,
    AdminPersonOut,
    Hours,
    LocationEdit,
    LocationNew,
    PersonEdit,
)

# The lock (A-17) is on the whole router.
router = APIRouter(prefix="/admin", dependencies=[Depends(require_role("editor"))])


@router.get("/locations", response_model=list[AdminLocationOut])
async def list_locations(session: Session) -> list[AdminLocationOut]:
    return await campus_edit.list_locations(session)


@router.post("/locations", response_model=AdminLocationOut, status_code=201)
async def add_location(
    body: LocationNew, admin: CurrentAdmin, session: Session
) -> AdminLocationOut:
    try:
        added = await campus_edit.add_location(session, admin.id, body)
    except NotFound as e:
        raise HTTPException(404, str(e)) from e
    except AlreadyThere as e:
        raise HTTPException(409, str(e)) from e
    forget_nlp()
    return added


@router.put("/locations/{location_id}", response_model=AdminLocationOut)
async def edit_location(
    location_id: Id, body: LocationEdit, admin: CurrentAdmin, session: Session
) -> AdminLocationOut:
    return await _edit_location(location_id, body.model_dump(exclude_unset=True), admin.id, session)


@router.put("/hours/{location_id}", response_model=AdminLocationOut)
async def edit_hours(
    location_id: Id, body: Hours, admin: CurrentAdmin, session: Session
) -> AdminLocationOut:
    """The body is the hours themselves: {"mon": "08:30-22:00", "sun": "closed"}. {} = unknown."""
    return await _edit_location(location_id, {"openingHours": body}, admin.id, session)


async def _edit_location(
    location_id: int, changes: dict, admin_id: int, session: Session
) -> AdminLocationOut:
    try:
        changed = await campus_edit.edit_location(session, admin_id, location_id, changes)
    except NotFound as e:
        raise HTTPException(404, str(e)) from e
    forget_nlp()
    return changed


@router.delete("/locations/{location_id}", status_code=204)
async def delete_location(location_id: Id, admin: CurrentAdmin, session: Session) -> None:
    try:
        await campus_edit.delete_location(session, admin.id, location_id)
    except NotFound as e:
        raise HTTPException(404, str(e)) from e
    forget_nlp()


@router.get("/people", response_model=list[AdminPersonOut])
async def list_people(session: Session) -> list[AdminPersonOut]:
    return await campus_edit.list_people(session)


@router.put("/people/{person_id}", response_model=AdminPersonOut)
async def edit_person(
    person_id: Id, body: PersonEdit, admin: CurrentAdmin, session: Session
) -> AdminPersonOut:
    try:
        changed = await campus_edit.edit_person(
            session, admin.id, person_id, body.model_dump(exclude_unset=True)
        )
    except NotFound as e:
        raise HTTPException(404, str(e)) from e
    forget_nlp()
    return changed
