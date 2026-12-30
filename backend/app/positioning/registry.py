"""Published WiFi maps (radio maps), one active version per building (A-15).

publish_radio_map() stores a map made by tools/train_positioning.py and makes it the one the
phone downloads (GET /buildings/{code}/radio-map). A clearly worse map is refused and the old
one stays active (A-20). Older versions are kept and can come back.

The map holds the real WiFi ids (BSSIDs) of the building: once published, ANYONE can download
it. Only publish the real one after the team has agreed (see docs/kvkk-checklist.md).
"""

import hashlib
import json
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

from sqlalchemy import insert, select, update
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine

from app.db.models import Building, RadioMapVersion

MAX_FLOOR_LOSS = 0.02  # floor accuracy may fall by 2 points
MAX_ERROR_GROWTH = 1.10  # the median error may grow by 10%
EPS = 1e-9  # 0.98 - 0.02 is not exactly 0.96 for a computer


def map_version(payload: dict[str, Any]) -> str:
    """A version name taken from the content: the same map always gets the same name."""
    content = {k: v for k, v in payload.items() if k not in ("version", "building")}
    return hashlib.sha256(json.dumps(content, sort_keys=True).encode()).hexdigest()[:16]


class WorseMap(Exception):
    """The new map was refused and the old one stays active. The text says why."""


@dataclass(frozen=True)
class Published:
    id: int
    version: str
    previous: str | None  # the version that was active before
    previous_metrics: dict[str, Any] | None


def why_worse(old: Mapping[str, Any] | None, new: Mapping[str, Any] | None) -> str | None:
    """The gate (Project.md C11): the reason to refuse the new map, or None if it is fine.

    A new survey is never exactly as good as the last one, so a little worse is allowed.
    The numbers come with the map (tools/train_positioning.py measures them).
    """
    if not old:
        return None  # nothing to compare with
    if not new:
        return "The new map has no accuracy numbers, so it cannot be compared with the active one."
    if new["floorAcc"] < old["floorAcc"] - MAX_FLOOR_LOSS - EPS:
        return f"Floor accuracy would fall from {old['floorAcc']:.1%} to {new['floorAcc']:.1%}."
    if new["medianM"] > old["medianM"] * MAX_ERROR_GROWTH + EPS:
        return f"The median error would grow from {old['medianM']} m to {new['medianM']} m."
    return None


async def publish(
    conn: AsyncConnection, building_code: str, payload: dict[str, Any], force: bool = False
) -> Published:
    """Make this map the active one of the building. The caller commits.

    Raises WorseMap if it is clearly worse than the active map (unless `force`), and
    ValueError for an unknown building. Publishing the active map again changes nothing.
    """
    version = map_version(payload)
    metrics = payload.get("metrics")
    # The lock makes a second publisher wait, so there are never two active maps.
    building_id = await conn.scalar(
        select(Building.id).where(Building.code == building_code).with_for_update()
    )
    if building_id is None:
        raise ValueError(f"There is no building {building_code!r} in the database.")
    mine = RadioMapVersion.building_id == building_id
    old = (
        await conn.execute(
            select(RadioMapVersion.id, RadioMapVersion.version, RadioMapVersion.metrics).where(
                mine, RadioMapVersion.is_active
            )
        )
    ).first()
    if old and old.version == version:
        return Published(old.id, version, version, old.metrics)
    if old and not force and (reason := why_worse(old.metrics, metrics)):
        raise WorseMap(reason)

    await conn.execute(update(RadioMapVersion).where(mine).values(is_active=False))
    # An older version that comes back is switched on again, not stored twice.
    map_id = await conn.scalar(
        update(RadioMapVersion)
        .where(mine, RadioMapVersion.version == version)
        .values(is_active=True)
        .returning(RadioMapVersion.id)
    )
    if map_id is None:
        map_id = await conn.scalar(
            insert(RadioMapVersion)
            .values(
                building_id=building_id,
                version=version,
                payload={**payload, "version": version, "building": building_code},
                metrics=metrics,
                is_active=True,
            )
            .returning(RadioMapVersion.id)
        )
    assert map_id is not None
    return Published(map_id, version, old.version if old else None, old.metrics if old else None)


async def publish_radio_map(
    engine: AsyncEngine, building_code: str, payload: dict[str, Any], force: bool = False
) -> str:
    """The same for a script: opens its own transaction and returns the version."""
    async with engine.begin() as conn:  # all or nothing
        return (await publish(conn, building_code, payload, force)).version
