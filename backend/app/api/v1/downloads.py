"""A-15: the two maps the phone downloads and keeps (K10).

GET /buildings/{code}/nav-graph  the walking map: snap the dot to a corridor, work offline.
GET /buildings/{code}/radio-map  the WiFi map: find the position on the phone itself.

To save downloads the phone sends back the ETag it got last time (If-None-Match); if the map
is still the same the answer is 304 with no body.
"""

import hashlib
import json
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Header, HTTPException, Response

from app.db.repository import CampusRepository, get_repository

router = APIRouter()

Repo = Annotated[CampusRepository, Depends(get_repository)]
IfNoneMatch = Annotated[str | None, Header()]

# The database and the app spell a few kinds differently.
_NODE_KIND = {"stair": "stairs", "connector": "junction"}
_EDGE_KIND = {"ramp": "walk"}  # the app has no ramp kind; a ramp is walked like a corridor


def _digest(content: dict[str, Any]) -> str:
    """A fingerprint of the content: the same map always gives the same one, any change
    (a node moved, an area closed, a new WiFi map) gives a new one. Nothing to remember."""
    return hashlib.sha256(
        json.dumps(content, sort_keys=True, separators=(",", ":")).encode()
    ).hexdigest()


def _matches(if_none_match: str | None, etag: str) -> bool:
    """Does the tag the phone sent name this version? It may be weak (W/"...") or a list."""
    if not if_none_match:
        return False
    sent = {t.strip().removeprefix("W/") for t in if_none_match.split(",")}
    return etag in sent or "*" in sent


def _send(content: dict[str, Any], digest: str, if_none_match: str | None) -> Response:
    etag = f'"{digest[:32]}"'
    headers = {"ETag": etag, "Cache-Control": "no-cache"}  # keep it, but ask every time
    if _matches(if_none_match, etag):
        return Response(status_code=304, headers=headers)
    body = json.dumps(content, separators=(",", ":"))
    return Response(body, media_type="application/json", headers=headers)


@router.get("/buildings/{code}/nav-graph")
async def get_nav_graph(code: str, repo: Repo, if_none_match: IfNoneMatch = None) -> Response:
    """The public walking map, in the shape of NavGraph (frontend/src/api/types.ts)."""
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
    digest = _digest(graph)
    graph["version"] = int(digest[:8], 16)
    return _send(graph, digest, if_none_match)


@router.get("/buildings/{code}/radio-map")
async def get_radio_map(code: str, repo: Repo, if_none_match: IfNoneMatch = None) -> Response:
    """The active WiFi map (GpRadioMap in frontend/src/services/positioning/LocalGpEstimator.ts).

    It is in the database only after app/positioning/registry.py published it.
    """
    exists, payload = await repo.active_radio_map(code)
    if not exists:
        raise HTTPException(404, "Building not found.")
    if payload is None:
        raise HTTPException(404, "This building has no WiFi map yet.")
    return _send(payload, _digest(payload), if_none_match)
