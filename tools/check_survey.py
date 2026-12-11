"""Check a WiFi survey file from the collector app (C-05 / S-05) and add the coordinates.

Run from the backend folder with the virtual environment on:
    python ../tools/check_survey.py --list-points              # labels to put on the plan
    python ../tools/check_survey.py phone.csv                  # only check
    python ../tools/check_survey.py phone.csv other.csv --out ../data/fingerprints/survey_d0.csv
Exit code 1 when something must be fixed (too few scans, unknown label, ...).
"""

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app.positioning.survey import (
    MIN_SCANS,
    check,
    complete,
    dedupe,
    load_raw,
    survey_points,
    write_checked,
)

DEFAULT_SEED = ROOT / "data" / "seed" / "fake_d_block.json"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("files", nargs="*", type=Path, help="CSV files from the collector app")
    parser.add_argument("--seed", type=Path, default=DEFAULT_SEED)
    parser.add_argument("--min-scans", type=int, default=MIN_SCANS)
    parser.add_argument("--out", type=Path, help="write the checked file with x and y filled in")
    parser.add_argument("--list-points", action="store_true", help="print the points to survey")
    args = parser.parse_args()

    seed = json.loads(args.seed.read_text(encoding="utf-8"))
    if args.list_points:
        print("label,floor,x,y")
        for label, floor, x, y in survey_points(seed):
            print(f"{label},{floor},{x:.1f},{y:.1f}")
        return 0
    if not args.files:
        parser.error("give at least one CSV file (or --list-points)")

    try:
        rows = [row for path in args.files for row in load_raw(path)]
    except (ValueError, OSError) as error:
        print(f"ERROR: {error}")
        return 1
    rows, removed = dedupe(rows)
    if removed:
        print(f"note: {removed} identical rows removed (the same export given twice?)")
    rows = complete(rows, seed)
    report = check(rows, seed, args.min_scans)
    print(f"{report.rows} rows, {report.points} points, devices: {', '.join(report.devices)}")
    for label, count in sorted(report.scans_per_point.items()):
        print(f"  {label:10} {count:3} scans")
    if report.problems:
        print("\nPROBLEMS (fix these before S-05 counts as done):")
        for problem in report.problems:
            print(f"  - {problem}")
        return 1
    print("\nOK: every point has enough scans.")
    if args.out:
        write_checked(rows, args.out)
        print(f"written: {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
