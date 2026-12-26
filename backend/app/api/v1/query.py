"""POST /query: a question in normal language, answered (docs/api-contract.md, section 2.3).

    "D232 nerede?" -> Elif's language chain (NlpService) -> verified answer
                   -> if we know where the user is: the walking route too (A-11, A-12)

POST and not GET, so the question never shows up in a web address or a log (A-19).
"""

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

from app.api.v1.routes import find_door, find_start
from app.core.errors import ApiError
from app.db.repository import CampusRepository, get_repository
from app.nlp.composer import QueryResponse
from app.nlp.parsed import Intent
from app.nlp.resolver import Origin
from app.nlp.service import NlpService
from app.nlp.store import get_nlp
from app.routing.graph import NavGraph
from app.routing.planner import NoAccessibleRoute, RouteNotFound, plan_route
from app.routing.steps import build_route
from app.routing.store import get_graph
from app.schemas.route import FromLocation, FromNode, FromPosition

router = APIRouter()

Repo = Annotated[CampusRepository, Depends(get_repository)]
Graph = Annotated[NavGraph, Depends(get_graph)]
Nlp = Annotated[NlpService, Depends(get_nlp)]


class QueryIn(BaseModel):
    text: Annotated[str, Field(min_length=1, max_length=300)]
    lang: Literal["auto", "en", "tr"] = "auto"  # accepted; both languages are always answered
    accessible: bool = False
    origin: FromNode | FromLocation | FromPosition | None = None  # where the user is, if known


async def where_am_i(body: QueryIn, repo: CampusRepository, graph: NavGraph) -> int | None:
    """The node where the user is, or None. Unlike /route, not knowing is no error here:
    the question is still answered, only without a route."""
    if body.origin is None:
        return None
    try:
        node_id = await find_start(body.origin, body.accessible, repo, graph)
    except (ApiError, HTTPException):
        return None
    return node_id if node_id in graph.nodes else None


async def route_to(
    location_id: int, start_id: int, accessible: bool, repo: CampusRepository, graph: NavGraph
) -> dict | None:
    """The walking route as in POST /route, or None if there is none (the answer still comes)."""
    try:
        code, goal_id = await find_door(repo, location_id)
        path = plan_route(graph, start_id, goal_id, accessible)
    except (ApiError, HTTPException, RouteNotFound, NoAccessibleRoute):
        return None
    return build_route(path, code, accessible).model_dump()


@router.post("/query", response_model=QueryResponse)
async def query(body: QueryIn, repo: Repo, graph: Graph, nlp: Nlp) -> QueryResponse:
    # 1. Where is the user? (optional)
    start_id = await where_am_i(body, repo, graph)
    origin = None
    if start_id is not None:
        here = graph.nodes[start_id]
        origin = Origin(here.floor, here.x, here.y)  # lets "nearest toilet" pick the nearest

    # 2. Understand and answer (Elif's chain: parser -> resolver -> validation -> templates).
    # In a thread: asking the local model may take a second, other requests go on meanwhile.
    outcome = await run_in_threadpool(nlp.answer, body.text, origin, body.accessible)
    response = outcome.response

    # 3. The user wants to go to exactly one known place and we know where they are: add the way.
    goes_somewhere = response.intent is Intent.NAVIGATE and response.clarification is None
    if start_id is not None and goes_somewhere and len(response.results) == 1:
        place = response.results[0].locationId
        response.route = await route_to(place, start_id, body.accessible, repo, graph)
    return response
