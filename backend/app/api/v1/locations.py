"""GET /api/v1/locations/search?q=...  (see docs/api-contract.md section 2.2)

Typo-tolerant: the text is folded (Turkish letters removed) and compared with
`locations.search_text` using pg_trgm word similarity.
"""
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.text import fold_tr
from app.db.session import get_session

router = APIRouter()

# "'term' <% search_text" means: some word of search_text is similar to the term.
# An exact room code (d232 / d 232) always comes first.
SEARCH_SQL = text("""
SELECT l.id, l.code, l.name, l.type, b.code AS building, f.level AS floor,
       ST_X(l.geom) AS x, ST_Y(l.geom) AS y, l.is_accessible,
       CASE WHEN replace(lower(l.code), '-', '') = :compact THEN 2.0
            ELSE word_similarity(:q, l.search_text) END AS score
FROM locations l
JOIN floors f ON f.id = l.floor_id
JOIN buildings b ON b.id = f.building_id
WHERE l.is_active
  AND (:q <% l.search_text OR replace(lower(l.code), '-', '') = :compact)
  AND (CAST(:type AS text) IS NULL OR l.type = :type)
  AND (CAST(:building AS text) IS NULL OR b.code = :building)
ORDER BY score DESC, l.code
LIMIT :limit
""")


class LocationOut(BaseModel):
    locationId: int
    code: str
    name: str
    type: str
    building: str
    floor: int
    x: float | None
    y: float | None
    accessible: bool


@router.get("/locations/search", response_model=list[LocationOut])
async def search_locations(
    session: Annotated[AsyncSession, Depends(get_session)],
    q: Annotated[str, Query(min_length=1, max_length=100)],
    type: str | None = None,
    building: str | None = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 10,
) -> list[LocationOut]:
    folded = fold_tr(q)
    if not folded:  # the user typed only punctuation
        return []
    rows = await session.execute(
        SEARCH_SQL,
        {"q": folded, "compact": folded.replace(" ", ""), "type": type,
         "building": building, "limit": limit},
    )
    return [
        LocationOut(locationId=r.id, code=r.code, name=r.name, type=r.type, building=r.building,
                    floor=r.floor, x=r.x, y=r.y, accessible=r.is_accessible)
        for r in rows
    ]
