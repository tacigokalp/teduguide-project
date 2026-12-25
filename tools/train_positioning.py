"""Survey CSVs -> radio map, metrics and parity file, with one command (step C-10).

    python tools/train_positioning.py ~/surveys/*.csv --since 2026-12-22

--since drops older rows (test scans left on a phone). The same rows in several
exports are counted once. The outputs are built from real measurements, so they are
written to data/positioning/out/, which git ignores.
"""

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app.positioning.gp import build_gp_map, gp_leave_one_point_out, load_cells
from app.positioning.survey import dedupe, load_raw
from app.positioning.train import (
    BASELINE,
    build_map,
    choose,
    finish_map,
    fit_tau,
    group_scans,
    leave_one_point_out,
    load_points,
    parity_cases,
    render_report,
    summarise,
    tune,
)

DEFAULT_POINTS = ROOT / "data" / "positioning" / "d_block_points.json"
DEFAULT_CELLS = ROOT / "data" / "positioning" / "d_block_cells.json"
DEFAULT_OUT = ROOT / "data" / "positioning" / "out"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv", nargs="+", type=Path)
    parser.add_argument("--points", type=Path, default=DEFAULT_POINTS)
    parser.add_argument("--cells", type=Path, default=DEFAULT_CELLS)
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    parser.add_argument("--since", default="", help="drop rows before this UTC date (YYYY-MM-DD)")
    parser.add_argument("--building", default="D")
    parser.add_argument("--report", type=Path, help="write the accuracy report (markdown)")
    args = parser.parse_args(argv)

    try:
        rows = [row for path in args.csv for row in load_raw(path)]
        kept = [r for r in rows if r.ts >= args.since]
        unique, repeated = dedupe(kept)
        points = load_points(json.loads(args.points.read_text(encoding="utf-8")))
        scans = group_scans(unique, points)
        cells = load_cells(json.loads(args.cells.read_text(encoding="utf-8")))
    except (OSError, ValueError, KeyError) as error:
        print(f"ERROR: {error}")
        return 1
    if len({s.label for s in scans}) < 2:
        print("ERROR: at least two measured points are needed")
        return 1
    print(
        f"{len(rows)} rows read, {len(rows) - len(kept)} before --since, "
        f"{repeated} repeated; {len(scans)} scans at "
        f"{len({s.label for s in scans})} points"
    )

    table = tune(scans, points)
    best = choose(table)
    config = {
        "feature_mode": best["featureMode"],
        "metric": best["metric"],
        "pos_k": best["posK"],
        "ap_share": best["apShare"],
    }
    outcomes = leave_one_point_out(scans, points, **config)
    tau = fit_tau(outcomes)
    outcomes = leave_one_point_out(scans, points, tau=tau, **config)
    report = summarise(outcomes)
    baseline = next(r for r in table if all(r[k] == v for k, v in BASELINE.items()))
    metrics = {
        "method": "leave one reference point out",
        "chosen": {**{k: best[k] for k in BASELINE}, "tauDb": tau},
        **report,
        "baseline": baseline,
        "fallbackShare": round(
            sum(o.fix is None or o.fix.fallback_required for o in outcomes) / len(outcomes), 4
        ),
        "note": "settings were chosen on these same folds, so expect slightly worse live numbers",
        "allConfigs": table,
    }

    version = f"{args.building}-{max(s.ts for s in scans)[:10]}-1"
    radio = finish_map(build_map(scans, points, tau=tau, **config), args.building, version, report)
    try:
        gp = summarise(gp_leave_one_point_out(scans, points, cells))
        gp_map = finish_map(build_gp_map(scans, points, cells), args.building, version, gp)
    except ValueError as error:
        print(f"ERROR: {error}")
        return 1
    metrics["gp"] = gp
    args.out.mkdir(parents=True, exist_ok=True)
    for name, data in (
        ("radio_map.json", radio),
        ("radio_map_gp.json", gp_map),
        ("metrics.json", metrics),
        ("parity.json", {"radioMap": "radio_map.json", "cases": parity_cases(radio, scans)}),
    ):
        indent = 2 if name == "metrics.json" else None
        (args.out / name).write_text(json.dumps(data, indent=indent), encoding="utf-8")

    if args.report:
        floors = len({points[s.label].floor for s in scans})
        text = render_report(metrics, len({s.label for s in scans}), floors)
        args.report.write_text(text, encoding="utf-8")

    summary = {k: metrics[k] for k in ("chosen", "floorAcc", "medianM", "p75M", "p90M", "noAnswer")}
    print(json.dumps(summary, indent=2))
    print("GP map:", json.dumps({k: gp[k] for k in ("floorAcc", "medianM", "p75M", "p90M", "noAnswer")}))
    print(f"APs in the maps: {len(radio['aps'])} k-NN, {len(gp_map['aps'])} GP; written to {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
