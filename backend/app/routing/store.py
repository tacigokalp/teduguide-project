"""Keeps one NavGraph in memory for the whole server.

The first route request reads the map from the database, the next ones reuse it.
"""

from typing import Annotated

from fastapi import Depends

from app.db.repository import CampusRepository, get_repository
from app.routing.graph import NavGraph

_graph: NavGraph | None = None


async def get_graph(repo: Annotated[CampusRepository, Depends(get_repository)]) -> NavGraph:
    global _graph
    if _graph is None:
        graph = NavGraph()
        graph.build(await repo.all_nodes(), await repo.all_edges())
        if not graph.nodes:
            return graph  # the database is still empty: look again next time
        _graph = graph
    return _graph


def forget_graph() -> None:
    """Call this after the map changed in the database. The next request reads it again."""
    global _graph
    _graph = None
