"""POST /route: the way from where you are to a room (docs/api-contract.md, section 2.4).

POST and not GET, so a position never shows up in a web address or a log.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException

from app.core.errors import ApiError
from app.db.repository import CampusRepository, get_repository
from app.routing.graph import NavGraph, PositionOffGraph
from app.routing.planner import NoAccessibleRoute, RouteNotFound, plan_route
from app.routing.steps import build_route
from app.routing.store import get_graph
from app.schemas.route import FromLocation, FromNode, FromPosition, RouteIn, RouteOut

router = APIRouter()

Repo = Annotated[CampusRepository, Depends(get_repository)]
Graph = Annotated[NavGraph, Depends(get_graph)]


async def find_door(repo: CampusRepository, location_id: int) -> tuple[str, int]:
    """(room code, door node). An error if there is no such room, or it has no door on the map."""
    door = await repo.get_door(location_id)
    if door is None:
        raise HTTPException(404, "Location not found.")
    code, node_id = door
    if node_id is None:
        raise ApiError(404, "ROUTE_NOT_FOUND", f"{code} is not on the walking map yet.")
    return code, node_id


async def find_start(
    start: FromNode | FromLocation | FromPosition,
    accessible: bool,
    repo: CampusRepository,
    graph: NavGraph,
) -> int:
    """The node where the user is. An error if we cannot find it."""
    if isinstance(start, FromNode):
        return start.nodeId
    if isinstance(start, FromLocation):
        _, node_id = await find_door(repo, start.locationId)
        return node_id
    try:
        node = graph.nearest_node(
            start.buildingCode, start.floor, start.x, start.y, accessible=accessible
        )
    except PositionOffGraph as e:
        raise ApiError(
            422, "POSITION_OFF_GRAPH", "Your position is too far from every corridor we know."
        ) from e
    return node.id


@router.post("/route", response_model=RouteOut)
async def route(body: RouteIn, repo: Repo, graph: Graph) -> RouteOut:
    # 1. Where from, where to?
    start_id = await find_start(body.start, body.accessible, repo, graph)
    code, goal_id = await find_door(repo, body.to.locationId)

    # 2. The best way (A-11), then 3. the instructions (A-12).
    try:
        path = plan_route(graph, start_id, goal_id, body.accessible)
    except RouteNotFound as e:
        raise ApiError(404, "ROUTE_NOT_FOUND", "No route found.") from e
    except NoAccessibleRoute as e:
        alternative = build_route(e.alternative, code)
        raise ApiError(
            409,
            "NO_ACCESSIBLE_ROUTE",
            "There is no step-free route to this place.",
            {"alternative": alternative.model_dump()},
        ) from e
    return build_route(path, code, body.accessible)
