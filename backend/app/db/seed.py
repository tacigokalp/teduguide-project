"""Put campus data from a JSON file into the database (A-08).

Idempotent: running it twice gives the same rows, because every write is
"insert, or update if it already exists".

Run it with the command line tool:  python tools/build_seed.py
"""

import json
from pathlib import Path
from typing import Any

from geoalchemy2 import WKTElement
from sqlalchemy import delete, func, select, tuple_, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.text import fold_tr
from app.db.models import (
    AccessPoint,
    AdminUser,
    Base,
    Building,
    Floor,
    Location,
    NavEdge,
    NavNode,
    Person,
)

# repo root = backend/app/db/seed.py -> three levels up
SEED_FOLDER = Path(__file__).resolve().parents[3] / "data" / "seed"
DEFAULT_SEED_FILE = SEED_FOLDER / "fake_d_block.json"  # small made-up data for the tests
REAL_SEED_FILE = SEED_FOLDER / "d_block.json"  # the real D block (tools/export_seed.py)


def load_seed(path: Path = DEFAULT_SEED_FILE) -> dict[str, Any]:
    data: dict[str, Any] = json.loads(path.read_text(encoding="utf-8"))
    validate_seed(data)
    return data


def validate_seed(data: dict[str, Any]) -> None:
    """Catch typos in the data file before touching the database."""
    levels = {f["level"] for f in data["floors"]}
    refs = [n["ref"] for n in data["nodes"]]
    if len(refs) != len(set(refs)):
        raise ValueError("node ref codes must be unique inside one building")
    for n in data["nodes"]:
        if n["level"] not in levels:
            raise ValueError(f"node {n['ref']}: unknown floor level {n['level']}")
    for e in data["edges"]:
        for end in (e["a"], e["b"]):
            if end not in refs:
                raise ValueError(f"edge {e['a']} -> {e['b']}: unknown node {end}")
    codes = [loc["code"] for loc in data["locations"]]
    if len(codes) != len(set(codes)):
        raise ValueError("location codes must be unique")
    for loc in data["locations"]:
        if loc["level"] not in levels:
            raise ValueError(f"location {loc['code']}: unknown floor level {loc['level']}")
        if loc.get("door") and loc["door"] not in refs:
            raise ValueError(f"location {loc['code']}: unknown door node {loc['door']}")
    names = [p["full_name"] for p in data.get("people", [])]
    if len(names) != len(set(names)):
        raise ValueError("people names must be unique in the seed file")
    for person in data.get("people", []):
        if person["office"] not in codes:
            raise ValueError(f"person {person['full_name']}: unknown office {person['office']}")


def location_search_text(code: str, name: str, name_tr: str | None) -> str:
    """The same function that folds the user's search text (A-05). Also used by A-18."""
    return fold_tr(f"{code} {name} {name_tr or ''}")


def person_search_text(title: str | None, full_name: str) -> str:
    return fold_tr(f"{title or ''} {full_name}")


def _point(x: float, y: float) -> WKTElement:
    return WKTElement(f"POINT({x} {y})", srid=0)


async def _upsert(
    session: AsyncSession, model: Any, values: dict[str, Any], keys: list[Any]
) -> int:
    """INSERT ... ON CONFLICT (keys) DO UPDATE ... RETURNING id."""
    insert_stmt = pg_insert(model).values(**values)
    key_names = {k.key for k in keys}
    changes = {name: insert_stmt.excluded[name] for name in values if name not in key_names}
    upsert = insert_stmt.on_conflict_do_update(index_elements=keys, set_=changes)
    return int((await session.execute(upsert.returning(model.id))).scalar_one())


async def seed(session: AsyncSession, data: dict[str, Any]) -> None:
    b = data["building"]
    building_id = await _upsert(session, Building, b, [Building.code])

    floor_ids: dict[int, int] = {}
    for f in data["floors"]:
        values = {**f, "building_id": building_id}
        floor_ids[f["level"]] = await _upsert(
            session, Floor, values, [Floor.building_id, Floor.level]
        )

    # Nodes and edges have no unique column in the table, so we look them up first.
    node_ids: dict[str, int] = {}
    for n in data["nodes"]:
        values = {
            "floor_id": floor_ids[n["level"]],
            "kind": n["kind"],
            "geom": _point(n["x"], n["y"]),
            "is_accessible": n["accessible"],
            "ref_code": n["ref"],
        }
        found = await session.scalar(
            select(NavNode.id)
            .join(Floor, NavNode.floor_id == Floor.id)
            .where(Floor.building_id == building_id, NavNode.ref_code == n["ref"])
        )
        if found is None:
            node_ids[n["ref"]] = int(
                (
                    await session.execute(pg_insert(NavNode).values(**values).returning(NavNode.id))
                ).scalar_one()
            )
        else:
            await session.execute(update(NavNode).where(NavNode.id == found).values(**values))
            node_ids[n["ref"]] = found

    for e in data["edges"]:
        values = {
            "from_node": node_ids[e["a"]],
            "to_node": node_ids[e["b"]],
            "weight_m": e["weight_m"],
            "kind": e["kind"],
            "is_accessible": e["accessible"],
            "floors_spanned": e["floors_spanned"],
        }
        found = await session.scalar(
            select(NavEdge.id).where(
                NavEdge.from_node == values["from_node"], NavEdge.to_node == values["to_node"]
            )
        )
        if found is None:
            await session.execute(pg_insert(NavEdge).values(**values))
        else:
            await session.execute(update(NavEdge).where(NavEdge.id == found).values(**values))

    location_ids: dict[str, int] = {}
    for loc in data["locations"]:
        values = {
            "floor_id": floor_ids[loc["level"]],
            "code": loc["code"],
            "name": loc["name"],
            "name_tr": loc.get("name_tr"),
            "type": loc["type"],
            "subtype": loc.get("subtype"),
            "geom": _point(loc["x"], loc["y"]),
            "door_node_id": node_ids.get(loc.get("door", "")),
            "is_accessible": loc["accessible"],
            "search_text": location_search_text(loc["code"], loc["name"], loc.get("name_tr")),
        }
        location_ids[loc["code"]] = await _upsert(session, Location, values, [Location.code])

    # People have no unique column either: we find them by name.
    for person in data.get("people", []):
        values = {
            "full_name": person["full_name"],
            "title": person.get("title"),
            "role": person.get("role"),
            "department": person.get("department"),
            "faculty": person.get("faculty"),
            "email": person.get("email"),
            "office_hours": person.get("office_hours"),
            "location_id": location_ids[person["office"]],
            "search_text": person_search_text(person.get("title"), person["full_name"]),
        }
        found = await session.scalar(
            select(Person.id).where(Person.full_name == person["full_name"])
        )
        if found is None:
            await session.execute(pg_insert(Person).values(**values))
        else:
            await session.execute(update(Person).where(Person.id == found).values(**values))


async def remove_old_rows(session: AsyncSession, data: dict[str, Any]) -> None:
    """Delete the rows of this building that are not in the file. Other buildings are not touched.

    Floors are never deleted, because WiFi measurements belong to a floor.

    Without this, nodes of an older map stay in the database and routes could use them.
    """
    building_id = select(Building.id).where(Building.code == data["building"]["code"])
    floors = select(Floor.id).where(Floor.building_id.in_(building_id))
    rooms = select(Location.id).where(Location.floor_id.in_(floors))
    nodes = select(NavNode.id).where(NavNode.floor_id.in_(floors))

    rows = await session.execute(
        select(NavNode.ref_code, NavNode.id).where(NavNode.floor_id.in_(floors))
    )
    node_ids = {ref: node_id for ref, node_id in rows}
    edges = [(node_ids[e["a"]], node_ids[e["b"]]) for e in data["edges"]]
    refs = [n["ref"] for n in data["nodes"]]
    codes = [loc["code"] for loc in data["locations"]]
    names = [p["full_name"] for p in data.get("people", [])]

    # People first: they are found through their room, and the room may be deleted below.
    statements = [
        delete(Person).where(Person.location_id.in_(rooms), Person.full_name.not_in(names)),
        delete(NavEdge).where(
            NavEdge.from_node.in_(nodes),
            NavEdge.to_node.in_(nodes),
            tuple_(NavEdge.from_node, NavEdge.to_node).not_in(edges),
        ),
        delete(Location).where(Location.floor_id.in_(floors), Location.code.not_in(codes)),
        delete(NavNode).where(
            NavNode.floor_id.in_(floors),
            NavNode.ref_code.is_(None) | NavNode.ref_code.not_in(refs),
        ),
    ]
    for statement in statements:
        await session.execute(statement.execution_options(synchronize_session=False))


COUNTED = [Building, Floor, NavNode, NavEdge, Location, Person, AccessPoint, AdminUser]


async def count_rows(session: AsyncSession) -> dict[str, int]:
    counts: dict[str, int] = {}
    for model in COUNTED:
        table = Base.metadata.tables[model.__tablename__]
        counts[table.name] = int(await session.scalar(select(func.count()).select_from(table)) or 0)
    return counts


async def run_seed(
    engine: AsyncEngine, data: dict[str, Any], replace: bool = False
) -> dict[str, int]:
    """Seed in one transaction (all or nothing), then return the row counts.

    replace=True also deletes what this building had before and is not in the file.
    """
    async with async_sessionmaker(engine, expire_on_commit=False)() as session:
        async with session.begin():
            await seed(session, data)
            if replace:
                await remove_old_rows(session, data)
        return await count_rows(session)
