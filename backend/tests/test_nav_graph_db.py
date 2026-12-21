"""NavGraph loaded from the real seeded database. Skipped when there is no database."""

import pytest
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from app.core.config import get_settings
from app.db.repository import CampusRepository
from app.db.seed import load_seed, run_seed
from app.routing.graph import NavGraph


@pytest.fixture
async def session():
    eng = create_async_engine(get_settings().database_url)
    try:
        async with eng.connect() as conn:
            await conn.execute(text("SELECT 1 FROM nav_nodes LIMIT 1"))
    except (OSError, SQLAlchemyError):
        await eng.dispose()
        pytest.skip("database with tables not available")
    await run_seed(eng, load_seed())
    async with AsyncSession(eng) as s:
        yield s
    await eng.dispose()


async def test_every_seeded_node_is_found_at_its_own_position(session):
    repo = CampusRepository(session)
    graph = NavGraph()
    graph.build(await repo.all_nodes(), await repo.all_edges())
    assert len(graph.nodes) >= len(load_seed()["nodes"])
    assert any(graph.neighbours.values())
    for n in graph.nodes.values():
        found = graph.nearest_node(n.building, n.floor, n.x, n.y)
        assert (found.floor, found.x, found.y) == (n.floor, n.x, n.y)
