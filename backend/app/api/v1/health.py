"""GET /api/v1/health: is the server alive? Used by hosting and uptime monitoring."""

import asyncio
import logging

from fastapi import APIRouter
from sqlalchemy import select

from app.db.models import RadioMapVersion
from app.db.session import get_engine

router = APIRouter()

VERSION = "0.1.0"
MAX_WAIT_S = 2.0


async def radio_map_state() -> str:
    """ "ok", "missing" (phones use QR or manual position) or "unknown" (database not reached)."""

    async def ask() -> bool:
        async with get_engine().connect() as conn:
            found = select(RadioMapVersion.id).where(RadioMapVersion.is_active).limit(1)
            return await conn.scalar(found) is not None

    try:
        return "ok" if await asyncio.wait_for(ask(), MAX_WAIT_S) else "missing"
    except Exception:  # noqa: BLE001  health must answer whatever happens to the database
        logging.getLogger(__name__).warning("health: the database did not answer")
        return "unknown"


@router.get("/health")
async def health() -> dict[str, str]:
    # `status` is about the server only: a missing WiFi map must not look like an outage.
    return {"status": "ok", "version": VERSION, "radioMap": await radio_map_state()}
