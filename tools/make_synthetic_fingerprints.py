"""Make FAKE WiFi fingerprints so the positioning code can be built before the real survey.

Run from the backend folder with the virtual environment on:
    python ../tools/make_synthetic_fingerprints.py
Another seed file, output file or random seed:
    python ../tools/make_synthetic_fingerprints.py --file X.json --out Y_SYNTHETIC.csv --seed 7

The data is SYNTHETIC: never report accuracy from it (see app/positioning/synthetic.py).
"""

import argparse
import json
import sys
from collections import Counter
from pathlib import Path

# Python only looks next to this script (tools/), so tell it where `app` lives.
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app.positioning.synthetic import SCANS_PER_POINT, generate, write_csv

DEFAULT_SEED_FILE = ROOT / "data" / "seed" / "fake_d_block.json"
DEFAULT_OUT = ROOT / "data" / "fingerprints" / "SYNTHETIC_d_block.csv"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--file", type=Path, default=DEFAULT_SEED_FILE, help="campus seed JSON")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT, help="CSV to write")
    parser.add_argument("--seed", type=int, default=42, help="random seed (same seed, same data)")
    parser.add_argument("--scans", type=int, default=SCANS_PER_POINT, help="scans per point/device")
    args = parser.parse_args()

    try:
        seed = json.loads(args.file.read_text(encoding="utf-8"))
        readings = generate(seed, rng_seed=args.seed, scans_per_point=args.scans)
        write_csv(readings, args.out)
    except (OSError, ValueError, KeyError) as error:  # a clear message, not a traceback
        parser.error(f"{type(error).__name__}: {error}")

    points = {(r.floor, r.point_label) for r in readings}
    per_floor = Counter(floor for floor, _ in points)
    print(f"Wrote {len(readings)} rows, {len(points)} points to {args.out}")
    for floor in sorted(per_floor):
        print(f"  floor {floor}: {per_floor[floor]} points")
    print("SYNTHETIC data: never report accuracy from it.")


if __name__ == "__main__":
    main()
