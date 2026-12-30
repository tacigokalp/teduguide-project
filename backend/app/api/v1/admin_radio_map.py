"""Admin: publish a new WiFi map (A-20, docs/api-contract.md section 2.6).

The map is built from the survey on a laptop (tools/train_positioning.py), not here: that is
too heavy for the free server. This endpoint checks it, compares it with the active map and
publishes it. Phones get it with their next GET /buildings/{code}/radio-map.
"""

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query

from app.api.v1.admin import CurrentAdmin, Session, require_role
from app.core.errors import ApiError
from app.db.models import AdminAction
from app.positioning.registry import WorseMap, publish
from app.schemas.radio_map import CheckedMap, RecalibrateOut

router = APIRouter(prefix="/admin", dependencies=[Depends(require_role("admin"))])

Public = Annotated[
    Literal["true"],
    Query(description="Say that you know it: ANYONE can download the map and its WiFi ids."),
]


@router.post("/recalibrate", response_model=RecalibrateOut)
async def recalibrate(
    body: CheckedMap, public: Public, admin: CurrentAdmin, session: Session, force: bool = False
) -> RecalibrateOut:
    """409 WORSE_RADIO_MAP: the map is clearly worse, the old one stays. `force` skips this."""
    building = body["building"]
    try:
        done = await publish(await session.connection(), building, body, force)
    except ValueError as e:
        raise HTTPException(404, "Building not found.") from e
    except WorseMap as e:
        raise ApiError(409, "WORSE_RADIO_MAP", f"{e} The old map stays active.") from e
    if done.previous != done.version:
        session.add(
            AdminAction(
                admin_id=admin.id,
                action="publish",
                table_name="radio_map_versions",
                record_id=done.id,
                diff={
                    "before": {"version": done.previous, "metrics": done.previous_metrics},
                    "after": {"version": done.version, "metrics": body["metrics"], "force": force},
                },
            )
        )
        await session.commit()  # the map and its audit row together
    return RecalibrateOut(
        version=done.version,
        building=building,
        previousVersion=done.previous,
        metrics=body["metrics"],
    )
