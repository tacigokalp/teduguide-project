"""A-15: GET /buildings/{code}/nav-graph, the walking map the phone downloads.

The phone keeps the map, so it can snap its dot to a corridor and work offline (K10).
To save downloads it sends back the ETag it got last time (If-None-Match); if the map is
still the same the answer is 304 with no body.

The shape is NavGraph in frontend/src/api/types.ts, so the app can use it as it is.
The radio map (the other half of A-15) waits for a team decision: it holds real WiFi ids.
"""

import hashlib
import json
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Header, HTTPException, Response

from app.db.repository import CampusRepository, get_repository

router = APIRouter()

Repo = Annotated[CampusRepository, Depends(get_repository)]

# The database and the app spell a few kinds differently.
_NODE_KIND = {"stair": "stairs", "connector": "junction"}
_EDGE_KIND = {"ramp": "walk"}  # the app has no ramp kind; a ramp is walked like a corridor


def _matches(if_none_match: str | None, etag: str) -> bool:
    """Does the tag the phone sent name this version? It may be weak (W/"...") or a list."""
    if not if_none_match:
        return False
    sent = {t.strip().removeprefix("W/") for t in if_none_match.split(",")}
    return etag in sent or "*" in sent


@router.get("/buildings/{code}/nav-graph")
async def get_nav_graph(
    code: str,
    repo: Repo,
    if_none_match: Annotated[str | None, Header()] = None,
) -> Response:
    found = await repo.public_nav_graph(code)
    if found is None:
        raise HTTPException(404, "Building not found.")
    nodes, edges = found
    graph: dict[str, Any] = {
        "block": code,
        "nodes": [
            {
                "id": n.id,
                "floor": n.floor,
                "x": n.x,
                "y": n.y,
                "kind": _NODE_KIND.get(n.kind, n.kind),
                "accessible": n.accessible,
                "room": n.room,
                "refCode": None,  # QR sticker ids are not in the database yet
            }
            for n in nodes
        ],
        "edges": [
            {
                "from": e.from_ref,
                "to": e.to_ref,
                "kind": _EDGE_KIND.get(e.kind, e.kind),
                "weightM": e.weight_m,
                "accessible": e.accessible,
            }
            for e in edges
        ],
    }
    # The version comes from the content itself: the same map always gets the same tag,
    # and any change (a node moved, an area closed) gives a new one. Nothing to remember.
    digest = hashlib.sha256(
        json.dumps(graph, sort_keys=True, separators=(",", ":")).encode()
    ).hexdigest()
    etag = f'"{digest[:32]}"'
    headers = {"ETag": etag, "Cache-Control": "no-cache"}  # keep it, but ask every time
    if _matches(if_none_match, etag):
        return Response(status_code=304, headers=headers)
    graph["version"] = int(digest[:8], 16)
    body = json.dumps(graph, separators=(",", ":"))
    return Response(body, media_type="application/json", headers=headers)
