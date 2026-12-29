"""Add an admin account, or change the password and role of an existing one (A-17).

Run from the backend folder with the virtual environment on:
    python ../tools/create_admin.py taci --role admin
It asks for the password twice. Nothing appears on the screen while you type: that is normal.
Roles: editor = rooms, people, hours. admin = everything.
It writes to the database in DATABASE_URL (your laptop's, unless you changed it).
"""

import argparse
import asyncio
import sys
from getpass import getpass
from pathlib import Path

# Python only looks next to this script (tools/), so tell it where `app` lives.
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from sqlalchemy import make_url
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from app.core.config import get_settings
from app.db.admins import save_admin

MIN_LENGTH = 12
MAX_LENGTH = 200  # the login accepts no more than this


async def main(username: str, password: str, role: str) -> None:
    engine = create_async_engine(get_settings().database_url)
    try:
        async with AsyncSession(engine) as session:
            is_new = await save_admin(session, username, password, role)
    finally:
        await engine.dispose()
    print(f"{'Added' if is_new else 'Updated'}: {username} ({role})")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("username")
    parser.add_argument("--role", choices=["editor", "admin"], default="editor")
    args = parser.parse_args()
    if not 1 <= len(args.username) <= 100:
        sys.exit("The username must have 1 to 100 characters.")

    print(f"Database: {make_url(get_settings().database_url).host}")
    first = getpass("Password: ")
    if not MIN_LENGTH <= len(first) <= MAX_LENGTH:
        sys.exit(f"The password must have {MIN_LENGTH} to {MAX_LENGTH} characters.")
    if getpass("Again: ") != first:
        sys.exit("The two passwords are different. Nothing was saved.")
    asyncio.run(main(args.username, first, args.role))
