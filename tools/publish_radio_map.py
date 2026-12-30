"""Publish a WiFi map so the phone can download it (A-15): GET /buildings/D/radio-map.

The map file is made by tools/train_positioning.py (data/positioning/out/radio_map_gp.json,
not in Git). It holds the REAL WiFi ids of the building, and after this ANYONE can download
it from the server in DATABASE_URL. Only do it when the team has agreed.

Run from the backend folder with the virtual environment on:
    python ../tools/publish_radio_map.py ../data/positioning/out/radio_map_gp.json --public
Publishing the same file again changes nothing. No restart is needed.
A map that is clearly worse than the active one is refused (A-20); --force skips this check.
"""

import argparse
import asyncio
import json
import sys
from pathlib import Path

# Python only looks next to this script (tools/), so tell it where `app` lives.
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import get_settings
from app.positioning.registry import WorseMap, publish_radio_map


async def main(path: Path, building: str, force: bool) -> None:
    payload = json.loads(path.read_text(encoding="utf-8"))
    url = get_settings().database_url
    engine = create_async_engine(url)
    try:
        version = await publish_radio_map(engine, building, payload, force)
    except WorseMap as e:
        sys.exit(f"Not published: {e} The old map stays active.")
    finally:
        await engine.dispose()
    host = make_url(url).host  # never print the password
    print(f"Published version {version} of block {building} on {host}:")
    print(f"  {len(payload.get('aps', []))} WiFi ids, {len(payload.get('floors', []))} floors.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("file", type=Path)
    parser.add_argument("--building", default="D")
    parser.add_argument(
        "--public",
        action="store_true",
        help="say that you know the map becomes public (required)",
    )
    parser.add_argument("--force", action="store_true", help="publish even a worse map")
    args = parser.parse_args()
    if not args.public:
        sys.exit("Not published: add --public to confirm that anyone may download this map.")
    asyncio.run(main(args.file, args.building, args.force))
