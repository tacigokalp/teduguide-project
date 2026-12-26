"""Published WiFi maps (radio maps), one active version per building (A-15).

publish_radio_map() stores a map made by tools/train_positioning.py and makes it the one the
phone downloads (GET /buildings/{code}/radio-map). Older versions are kept, so A-20 can
refuse a worse map and roll back.

The map holds the real WiFi ids (BSSIDs) of the building: once published, ANYONE can download
it. Only publish the real one after the team has agreed (see docs/kvkk-checklist.md).
"""

import hashlib
import json
from typing import Any

from sqlalchemy import insert, select, update
from sqlalchemy.ext.asyncio import AsyncEngine

from app.db.models import Building, RadioMapVersion


def map_version(payload: dict[str, Any]) -> str:
    """A version name taken from the content: the same map always gets the same name."""
    content = {k: v for k, v in payload.items() if k not in ("version", "building")}
    return hashlib.sha256(json.dumps(content, sort_keys=True).encode()).hexdigest()[:16]


async def publish_radio_map(
    engine: AsyncEngine,
    building_code: str,
    payload: dict[str, Any],
    metrics: dict[str, Any] | None = None,
) -> str:
    """Make this map the active one of the building and return its version.

    Publishing the same map again changes nothing. Raises ValueError for an unknown building.
    """
    version = map_version(payload)
    async with engine.begin() as conn:  # all or nothing
        building_id = await conn.scalar(select(Building.id).where(Building.code == building_code))
        if building_id is None:
            raise ValueError(f"There is no building {building_code!r} in the database.")
        await conn.execute(
            update(RadioMapVersion)
            .where(RadioMapVersion.building_id == building_id)
            .values(is_active=False)
        )
        existing = await conn.scalar(
            select(RadioMapVersion.id).where(
                RadioMapVersion.building_id == building_id, RadioMapVersion.version == version
            )
        )
        if existing is not None:
            await conn.execute(
                update(RadioMapVersion).where(RadioMapVersion.id == existing).values(is_active=True)
            )
        else:
            stored = {**payload, "version": version, "building": building_code}
            await conn.execute(
                insert(RadioMapVersion).values(
                    building_id=building_id,
                    version=version,
                    payload=stored,
                    metrics=metrics,
                    is_active=True,
                )
            )
    return version
