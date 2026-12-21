"""The tests use their own database (tedu_test), so they never touch the data of the real app.

It is created automatically on the same server. Without a server the database tests are skipped.
"""

import asyncio
import os
import subprocess
import sys
from pathlib import Path

import asyncpg
import pytest
from sqlalchemy import make_url

from app.core.config import Settings, get_settings

APP_URL = make_url(Settings().database_url)
TEST_URL = APP_URL.set(database=f"{APP_URL.database}_test")

# Must happen before a test reads the settings.
os.environ["DATABASE_URL"] = TEST_URL.render_as_string(hide_password=False)
get_settings.cache_clear()


async def create_test_database() -> bool:
    """False means: there is no database server."""
    url = APP_URL.set(drivername="postgresql").render_as_string(hide_password=False)
    try:
        connection = await asyncpg.connect(url, timeout=5)
    except (OSError, asyncpg.PostgresError):
        return False
    try:
        name = TEST_URL.database
        if not await connection.fetchval("SELECT 1 FROM pg_database WHERE datname = $1", name):
            await connection.execute(f'CREATE DATABASE "{name}"')
    finally:
        await connection.close()
    return True


@pytest.fixture(scope="session", autouse=True)
def test_database():
    if asyncio.run(create_test_database()):
        backend = Path(__file__).parents[1]
        subprocess.run(
            [sys.executable, "-m", "alembic", "upgrade", "head"],
            cwd=backend,
            check=True,
            capture_output=True,
        )
