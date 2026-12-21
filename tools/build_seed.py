"""Fill the database with the real D block (rooms, people, walking map).

Run from the backend folder with the virtual environment on:
    python ../tools/build_seed.py
You can run it as many times as you like: the row counts stay the same.
The building becomes exactly what is in the file: its rows that are not in the file are deleted.
Restart the server afterwards, because it keeps the walking map in memory.
Another data file:  python ../tools/build_seed.py --file ../data/seed/fake_d_block.json
"""

import argparse
import asyncio
import sys
from pathlib import Path

# Python only looks next to this script (tools/), so tell it where `app` lives.
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import get_settings
from app.db.seed import REAL_SEED_FILE, load_seed, run_seed


async def main(path: Path) -> None:
    data = load_seed(path)
    engine = create_async_engine(get_settings().database_url)
    try:
        counts = await run_seed(engine, data, replace=True)
    finally:
        await engine.dispose()
    print(f"Seeded from {path.name}. Row counts now:")
    for table, n in counts.items():
        print(f"  {table:<16} {n}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--file", type=Path, default=REAL_SEED_FILE)
    asyncio.run(main(parser.parse_args().file))
