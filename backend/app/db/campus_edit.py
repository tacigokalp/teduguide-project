"""Changes to rooms and people by an admin (A-18).

Every change also adds one row to the audit log (admin_actions). Both are saved by the same
commit, so there is never a change without its audit row, or the other way round.
"""

from typing import Any

from geoalchemy2 import WKTElement
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import AdminAction, Building, Floor, Location, Person
from app.db.seed import location_search_text, person_search_text
from app.nlp.normalizer import code_key
from app.schemas.admin import AdminLocationOut, AdminPersonOut, LocationNew

# Name in the JSON -> column in the table.
LOCATION_FIELDS = {
    "name": "name",
    "nameTr": "name_tr",
    "type": "type",
    "accessible": "is_accessible",
    "openingHours": "opening_hours",
}
PERSON_FIELDS = {
    "fullName": "full_name",
    "title": "title",
    "role": "role",
    "department": "department",
    "faculty": "faculty",
    "email": "email",
    "officeHours": "office_hours",
}


class NotFound(Exception):
    """There is no such row. The text is for the user."""


class AlreadyThere(Exception):
    """A room with this code exists already."""


# ------------------------------------------------------------------ reading

_LOCATIONS = (
    select(
        Location,
        Building.code,
        Floor.level,
        func.ST_X(Location.geom),
        func.ST_Y(Location.geom),
    )
    .join(Floor, Floor.id == Location.floor_id)
    .join(Building, Building.id == Floor.building_id)
    .where(Location.is_active)
)


def _location_out(row: Any) -> AdminLocationOut:
    loc, building, level, x, y = row
    return AdminLocationOut(
        locationId=loc.id,
        code=loc.code,
        name=loc.name,
        nameTr=loc.name_tr,
        type=loc.type,
        building=building,
        floor=level,
        x=x,
        y=y,
        accessible=loc.is_accessible,
        openingHours=loc.opening_hours,
    )


async def list_locations(session: AsyncSession) -> list[AdminLocationOut]:
    rows = await session.execute(_LOCATIONS.order_by(Location.code))
    return [_location_out(row) for row in rows]


async def _one_location(session: AsyncSession, location_id: int) -> AdminLocationOut:
    row = (await session.execute(_LOCATIONS.where(Location.id == location_id))).one()
    return _location_out(row)


def _person_out(person: Person, room: str | None) -> AdminPersonOut:
    return AdminPersonOut(
        personId=person.id,
        fullName=person.full_name,
        title=person.title,
        role=person.role,
        department=person.department,
        faculty=person.faculty,
        email=person.email,
        officeHours=person.office_hours,
        locationId=person.location_id,
        room=room,
    )


async def list_people(session: AsyncSession) -> list[AdminPersonOut]:
    rows = await session.execute(
        select(Person, Location.code)
        .outerjoin(Location, Location.id == Person.location_id)
        .order_by(Person.full_name)
    )
    return [_person_out(person, code) for person, code in rows]


# ------------------------------------------------------------------ helpers


def _log(
    session: AsyncSession, admin_id: int, action: str, table: str, record_id: int, diff: Any
) -> None:
    session.add(
        AdminAction(
            admin_id=admin_id, action=action, table_name=table, record_id=record_id, diff=diff
        )
    )


def _apply(
    row: Location | Person, changes: dict[str, Any], columns: dict[str, str]
) -> dict[str, Any]:
    """Puts the new values in the row. Returns {"before": ..., "after": ...} of what differs."""
    before, after = {}, {}
    for field, new in changes.items():
        old = getattr(row, columns[field])
        if new in ("", {}):
            new = None  # an emptied box in the form means "nothing"
        if new != old:
            before[field], after[field] = old, new
            setattr(row, columns[field], new)
    return {"before": before, "after": after} if after else {}


async def _lock_location(session: AsyncSession, location_id: int) -> Location:
    """The room, locked until our commit, so two admins cannot overwrite each other half-way."""
    location = await session.get(Location, location_id, with_for_update=True)
    if location is None or not location.is_active:
        raise NotFound("Location not found.")
    return location


async def _find_by_code(session: AsyncSession, code: str) -> Location | None:
    """Also finds another spelling ("d 232") and a deleted room, because codes are unique."""
    key = code_key(code)
    rows = await session.execute(select(Location.id, Location.code))
    for location_id, existing in rows:
        if code_key(existing) == key:
            return await session.get(Location, location_id, with_for_update=True)
    return None


# ------------------------------------------------------------------ changing


async def edit_location(
    session: AsyncSession, admin_id: int, location_id: int, changes: dict[str, Any]
) -> AdminLocationOut:
    location = await _lock_location(session, location_id)
    diff = _apply(location, changes, LOCATION_FIELDS)
    if diff:
        location.search_text = location_search_text(location.code, location.name, location.name_tr)
        _log(session, admin_id, "update", "locations", location.id, diff)
    await session.commit()
    return await _one_location(session, location_id)


async def add_location(session: AsyncSession, admin_id: int, new: LocationNew) -> AdminLocationOut:
    """Adds a room. A deleted room with the same code comes back with the new values.

    The room has no door on the walking map: search finds it, a route to it is not possible yet.
    """
    floor_id = await session.scalar(
        select(Floor.id)
        .join(Building, Building.id == Floor.building_id)
        .where(Building.code == new.building, Floor.level == new.floor)
    )
    if floor_id is None:
        raise NotFound(f"There is no floor {new.floor} in building {new.building}.")
    location = await _find_by_code(session, new.code)
    if location is not None and location.is_active:
        raise AlreadyThere(f"{location.code} exists already.")
    if location is None:
        location = Location(code=new.code)
        session.add(location)
    elif location.floor_id != floor_id:
        location.door_node_id = None  # it was on another floor, so the old door is wrong
    location.floor_id = floor_id
    location.name = new.name
    location.name_tr = new.nameTr or None
    location.type = new.type
    location.subtype = None
    if new.x is not None and new.y is not None:
        location.geom = WKTElement(f"POINT({new.x} {new.y})", srid=0)
    location.is_accessible = new.accessible
    location.is_active = True
    location.opening_hours = new.openingHours or None
    location.search_text = location_search_text(location.code, new.name, new.nameTr)
    await session.flush()  # gives a new room its id
    _log(session, admin_id, "create", "locations", location.id, {"after": new.model_dump()})
    await session.commit()
    return await _one_location(session, location.id)


async def delete_location(session: AsyncSession, admin_id: int, location_id: int) -> None:
    """Hides the room (is_active = false) and keeps the row, so a mistake can be undone."""
    location = await _lock_location(session, location_id)
    location.is_active = False
    before = {"code": location.code, "name": location.name}
    _log(session, admin_id, "delete", "locations", location.id, {"before": before})
    await session.commit()


async def edit_person(
    session: AsyncSession, admin_id: int, person_id: int, changes: dict[str, Any]
) -> AdminPersonOut:
    """`room` is a room code ("D215"), or null for no office."""
    person = await session.get(Person, person_id, with_for_update=True)
    if person is None:
        raise NotFound("Person not found.")
    office = await session.get(Location, person.location_id) if person.location_id else None
    old_room = room = office.code if office else None

    changes = dict(changes)
    if "room" in changes:
        wanted = changes.pop("room")
        location = await _find_by_code(session, wanted) if wanted and wanted.strip() else None
        if wanted and wanted.strip() and (location is None or not location.is_active):
            raise NotFound(f"There is no room {wanted}.")
        person.location_id = location.id if location else None
        room = location.code if location else None

    diff = _apply(person, changes, PERSON_FIELDS)
    if room != old_room:
        diff.setdefault("before", {})["room"] = old_room
        diff.setdefault("after", {})["room"] = room
    if diff:
        person.search_text = person_search_text(person.title, person.full_name)
        _log(session, admin_id, "update", "people", person.id, diff)
    await session.commit()
    return _person_out(person, room)
