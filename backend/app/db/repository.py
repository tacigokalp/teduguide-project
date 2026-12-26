"""CampusRepository: the only place where the API reads campus data with queries.

The endpoints never write SQL. Tests can replace this class with a fake one.
"""

from typing import Annotated, Any

from fastapi import Depends
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Building, Floor, Location, NavEdge, NavNode, Person, RadioMapVersion
from app.db.session import get_session
from app.nlp.index import LocationRecord, PersonRecord
from app.nlp.normalizer import code_key
from app.routing.graph import GraphEdge, GraphNode
from app.schemas.campus import BuildingOut, FloorOut, LocationOut, PersonOut

_LOCATION_COLUMNS = """
SELECT l.id, l.code, l.name, l.type, b.code AS building, f.level AS floor,
       ST_X(l.geom) AS x, ST_Y(l.geom) AS y, l.is_accessible
FROM locations l
JOIN floors f ON f.id = l.floor_id
JOIN buildings b ON b.id = f.building_id
"""

# Three ways to match, best first:
#   1. the exact room code ("d232", "D 232")
#   2. a person who sits there: EVERY typed word must be a WHOLE word of the name,
#      so "library" does not find somebody called "Ar"
#   3. similar text, typo tolerant (pg_trgm word similarity, "<%")
_PERSON_MATCH = """
EXISTS (SELECT 1 FROM people p
        WHERE p.location_id = l.id
          AND string_to_array(p.search_text, ' ') @> string_to_array(:q, ' '))
"""
# How similar a word must be (0..1). Measured on the fake data (11.12.2026): typos such as
# "libary" score 0.50 or more, unrelated words 0.43 or less. Check again with real data.
_SIMILARITY = text("SELECT set_config('pg_trgm.word_similarity_threshold', '0.45', true)")

# Exact code match. The dash counts: "D013" (office) is not "D0-13" (cafeteria) and "D2-7"
# (floor 2) is not "D-2-7" (floor -2). The rule is code_key() of the language chain (#37),
# which lives in Python, so search() first finds the ids in Python (_CODE_CANDIDATES_SQL).
_CODE_MATCH = "l.id = ANY(CAST(:exact AS int[]))"

# Every code that MIGHT be the typed code: dashes, dots and spaces ignored. code_key()
# then keeps only the real ones.
_CODE_CANDIDATES_SQL = text("""
SELECT l.id, l.code FROM locations l
WHERE l.is_active AND regexp_replace(lower(l.code), '[-. ]', '', 'g') = :loose
""")

_SEARCH_SQL = text(f"""
{_LOCATION_COLUMNS}
WHERE l.is_active
  AND ({_CODE_MATCH} OR {_PERSON_MATCH} OR :q <% l.search_text)
  AND (CAST(:type AS text) IS NULL OR l.type = :type)
  AND (CAST(:building AS text) IS NULL OR b.code = :building)
ORDER BY CASE WHEN {_CODE_MATCH} THEN 3
              WHEN {_PERSON_MATCH} THEN 2
              ELSE word_similarity(:q, l.search_text) END DESC,
         l.code
LIMIT :limit
""")

_BY_ID_SQL = text(f"{_LOCATION_COLUMNS} WHERE l.is_active AND l.id = :id")

# Everything the language chain (S-11) needs about every place and every person.
_ALL_LOCATIONS_SQL = text("""
SELECT l.id, l.code, l.name, l.name_tr, l.type, b.code AS building, f.level AS floor,
       ST_X(l.geom) AS x, ST_Y(l.geom) AS y, l.is_accessible, l.opening_hours
FROM locations l
JOIN floors f ON f.id = l.floor_id
JOIN buildings b ON b.id = f.building_id
WHERE l.is_active
ORDER BY l.code
""")
_ALL_PEOPLE_SQL = text("""
SELECT p.id, p.full_name, l.code AS office, p.title, p.role, p.office_hours
FROM people p
LEFT JOIN locations l ON l.id = p.location_id AND l.is_active
ORDER BY p.full_name
""")


def _location(row: object) -> LocationOut:
    r = row._mapping  # type: ignore[attr-defined]
    return LocationOut(
        locationId=r["id"],
        code=r["code"],
        name=r["name"],
        type=r["type"],
        building=r["building"],
        floor=r["floor"],
        x=r["x"],
        y=r["y"],
        accessible=r["is_accessible"],
    )


class CampusRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def search(
        self, folded: str, type: str | None, building: str | None, limit: int, key: str = ""
    ) -> list[LocationOut]:
        """`folded` is the user's text after fold_tr, `key` is code_key() of the raw text."""
        candidates = await self.session.execute(
            _CODE_CANDIDATES_SQL, {"loose": key.replace("_", "")}
        )
        exact = [row.id for row in candidates if code_key(row.code) == key]
        await self.session.execute(_SIMILARITY)  # only for this transaction
        rows = await self.session.execute(
            _SEARCH_SQL,
            {
                "q": folded,
                "exact": exact,
                "type": type,
                "building": building,
                "limit": limit,
            },
        )
        return [_location(row) for row in rows]

    async def get_location(self, location_id: int) -> LocationOut | None:
        row = (await self.session.execute(_BY_ID_SQL, {"id": location_id})).first()
        return _location(row) if row else None

    async def get_door(self, location_id: int) -> tuple[str, int | None] | None:
        """(room code, its door node on the walking map). None means: there is no such room."""
        row = (
            await self.session.execute(
                select(Location.code, Location.door_node_id).where(
                    Location.id == location_id, Location.is_active
                )
            )
        ).first()
        return (row.code, row.door_node_id) if row else None

    async def all_location_records(self) -> list[LocationRecord]:
        """Every active place, for the language chain's index (S-11)."""
        rows = (await self.session.execute(_ALL_LOCATIONS_SQL)).mappings()
        return [
            LocationRecord(
                code=r["code"],
                name=r["name"],
                name_tr=r["name_tr"],
                type=r["type"],
                id=r["id"],
                building=r["building"],
                floor=r["floor"],
                x=r["x"],
                y=r["y"],
                accessible=r["is_accessible"],
                opening_hours=r["opening_hours"],
            )
            for r in rows
        ]

    async def all_person_records(self) -> list[PersonRecord]:
        """Every person with the code of their office, for the language chain's index (S-11)."""
        rows = (await self.session.execute(_ALL_PEOPLE_SQL)).mappings()
        return [
            PersonRecord(
                full_name=r["full_name"],
                location_code=r["office"],
                id=r["id"],
                title=r["title"],
                role=r["role"],
                office_hours=r["office_hours"],
            )
            for r in rows
        ]

    async def get_person(self, person_id: int) -> PersonOut | None:
        p = await self.session.get(Person, person_id)
        if p is None:
            return None
        return PersonOut(
            personId=p.id,
            fullName=p.full_name,
            title=p.title,
            role=p.role,
            department=p.department,
            faculty=p.faculty,
            email=p.email,
            officeHours=p.office_hours,
            locationId=p.location_id,
        )

    async def list_buildings(self) -> list[BuildingOut]:
        rows = await self.session.execute(
            select(Building.code, Building.name, Floor.level)
            .outerjoin(Floor, Floor.building_id == Building.id)
            .order_by(Building.code, Floor.level)
        )
        found: dict[str, BuildingOut] = {}
        for code, name, level in rows:
            building = found.setdefault(code, BuildingOut(code=code, name=name, floors=[]))
            if level is not None:
                building.floors.append(level)
        return list(found.values())

    async def get_floors(self, building_code: str) -> list[FloorOut] | None:
        """None means: there is no such building."""
        building_id = await self.session.scalar(
            select(Building.id).where(Building.code == building_code)
        )
        if building_id is None:
            return None
        floors = await self.session.scalars(
            select(Floor).where(Floor.building_id == building_id).order_by(Floor.level)
        )
        return [
            FloorOut(floor=f.level, svgUrl=f.svg_url, widthM=f.width_m, heightM=f.height_m)
            for f in floors
        ]

    async def all_nodes(self) -> list[GraphNode]:
        """Every node of the walking map, restricted ones too (NavGraph leaves those out)."""
        rows = await self.session.execute(
            select(
                NavNode.id,
                Building.code,
                Floor.level,
                func.ST_X(NavNode.geom),
                func.ST_Y(NavNode.geom),
                NavNode.kind,
                NavNode.is_accessible,
                NavNode.is_restricted,
            )
            .join(Floor, Floor.id == NavNode.floor_id)
            .join(Building, Building.id == Floor.building_id)
        )
        return [GraphNode(*row) for row in rows]

    async def all_edges(self) -> list[GraphEdge]:
        rows = await self.session.execute(
            select(
                NavEdge.from_node,
                NavEdge.to_node,
                NavEdge.weight_m,
                NavEdge.kind,
                NavEdge.is_accessible,
                NavEdge.is_restricted,
                NavEdge.bidirectional,
                NavEdge.floors_spanned,
            )
        )
        return [GraphEdge(*row) for row in rows]

    async def active_radio_map(self, building_code: str) -> tuple[bool, dict[str, Any] | None]:
        """(does the building exist, its active WiFi map or None)."""
        building_id = await self.session.scalar(
            select(Building.id).where(Building.code == building_code)
        )
        if building_id is None:
            return False, None
        payload = await self.session.scalar(
            select(RadioMapVersion.payload)
            .where(RadioMapVersion.building_id == building_id, RadioMapVersion.is_active)
            .order_by(RadioMapVersion.created_at.desc())
            .limit(1)
        )
        return True, payload

    async def public_nav_graph(self, building_code: str) -> tuple[list[Any], list[Any]] | None:
        """(nodes, edges) of one building WITHOUT restricted areas, ordered so the same map
        always gives the same answer. None means: there is no such building."""
        building_id = await self.session.scalar(
            select(Building.id).where(Building.code == building_code)
        )
        if building_id is None:
            return None
        params = {"building": building_id}
        nodes = (await self.session.execute(_PUBLIC_NODES_SQL, params)).all()
        edges = (await self.session.execute(_PUBLIC_EDGES_SQL, params)).all()
        return list(nodes), list(edges)


# A-15: the public walking map. A restricted node is left out, and so is every line that
# touches it or is restricted itself. "room" is the room whose door this node is.
_PUBLIC_NODES_SQL = text("""
SELECT n.ref_code AS id, f.level AS floor, ST_X(n.geom) AS x, ST_Y(n.geom) AS y, n.kind,
       n.is_accessible AS accessible,
       (SELECT min(l.code) FROM locations l WHERE l.door_node_id = n.id AND l.is_active) AS room
FROM nav_nodes n
JOIN floors f ON f.id = n.floor_id
WHERE f.building_id = :building AND NOT n.is_restricted
ORDER BY n.ref_code
""")
_PUBLIC_EDGES_SQL = text("""
SELECT a.ref_code AS from_ref, b.ref_code AS to_ref, e.kind, e.weight_m,
       e.is_accessible AS accessible
FROM nav_edges e
JOIN nav_nodes a ON a.id = e.from_node
JOIN nav_nodes b ON b.id = e.to_node
JOIN floors f ON f.id = a.floor_id
WHERE f.building_id = :building
  AND NOT e.is_restricted AND NOT a.is_restricted AND NOT b.is_restricted
ORDER BY a.ref_code, b.ref_code
""")


def get_repository(session: Annotated[AsyncSession, Depends(get_session)]) -> CampusRepository:
    return CampusRepository(session)
