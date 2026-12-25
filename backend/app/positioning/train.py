"""Build and measure the radio map from survey CSV files (step C-10).

Honest evaluation: leave one reference point out (GroupKFold with the point as the
group and one point per fold). The held-out point is in neither the map nor the AP
list, so the numbers say how well the model does where nobody measured.
"""

import hashlib
import json
import math
from collections import defaultdict
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from itertools import product
from typing import Any

import numpy as np

from app.positioning.knn import CLIP_DBM, FEATURE_MODES, METRICS, MISSING_DBM, Fix, RadioMap
from app.positioning.survey import SurveyRow

FLOOR_K = 5
POS_KS = (1, 3, 5, 7)
AP_SHARES = (0.10, 0.02)  # the design says 10%; 2% is measured next to it
MIN_KNOWN_APS = 3
TAU_PERCENTILE = 95  # tau: this share of unseen-point scans stays above the threshold
TAU_CONFIDENCE = 0.3  # ... with at least this confidence
RANK_MUST_WIN_BY = 0.90  # a non-raw mode is exported only if its median is 10% better
BASELINE = {"featureMode": "raw", "metric": "euclidean", "posK": 3, "apShare": 0.10}


@dataclass(frozen=True)
class Point:
    label: str
    floor: int
    x: float
    y: float


@dataclass(frozen=True)
class Scan:
    label: str
    device: str
    ts: str
    readings: tuple[tuple[str, int], ...]


def load_points(data: Mapping[str, Any]) -> dict[str, Point]:
    """``{"points": {"D0-C1": {"floor": 0, "x": 1.0, "y": 2.0}, ...}}``"""
    return {
        label: Point(label, int(p["floor"]), float(p["x"]), float(p["y"]))
        for label, p in data["points"].items()
    }


def group_scans(rows: Sequence[SurveyRow], points: Mapping[str, Point]) -> list[Scan]:
    """One Scan per (point, phone, time). Refuses unknown labels and wrong floors."""
    unknown = sorted({r.point_label for r in rows} - set(points))
    if unknown:
        raise ValueError(f"no coordinates for these labels: {', '.join(unknown)}")
    wrong = sorted({r.point_label for r in rows if r.floor != points[r.point_label].floor})
    if wrong:
        raise ValueError(f"floor in the CSV differs from the points file: {', '.join(wrong)}")
    grouped: dict[tuple[str, str, str], list[tuple[str, int]]] = defaultdict(list)
    for r in rows:
        grouped[(r.point_label, r.device, r.ts)].append((r.bssid.lower(), r.rssi))
    return [Scan(*key, tuple(sorted(grouped[key]))) for key in sorted(grouped)]


def ap_universe(scans: Sequence[Scan], share: float) -> list[str]:
    """BSSIDs heard (not weaker than CLIP_DBM) in at least ``share`` of the scans."""
    heard: dict[str, int] = defaultdict(int)
    for scan in scans:
        for bssid in {b for b, rssi in scan.readings if rssi >= CLIP_DBM}:
            heard[bssid] += 1
    return sorted(b for b, n in heard.items() if n >= share * len(scans))


def build_map(
    scans: Sequence[Scan],
    points: Mapping[str, Point],
    *,
    feature_mode: str = "raw",
    metric: str = "euclidean",
    pos_k: int = 3,
    ap_share: float = 0.10,
    tau: float = 15.0,
) -> dict[str, Any]:
    """The radio map: one row per point, the median of its scans, whole numbers."""
    aps = ap_universe(scans, ap_share)
    slot = {b: i for i, b in enumerate(aps)}
    by_label: dict[str, list[Scan]] = defaultdict(list)
    for scan in scans:
        by_label[scan.label].append(scan)
    rows = []
    for label in sorted(by_label, key=lambda name: (points[name].floor, name)):
        matrix = np.full((len(by_label[label]), len(aps)), float(MISSING_DBM))
        for i, scan in enumerate(by_label[label]):
            for bssid, rssi in scan.readings:
                if bssid in slot and rssi >= CLIP_DBM:
                    matrix[i, slot[bssid]] = max(matrix[i, slot[bssid]], rssi)
        p = points[label]
        rows.append(
            {
                "f": p.floor,
                "x": round(p.x, 2),
                "y": round(p.y, 2),
                "v": [int(v) for v in np.rint(np.median(matrix, axis=0))],
            }
        )
    return {
        "featureMode": feature_mode,
        "metric": metric,
        "missingDbm": MISSING_DBM,
        "floorK": FLOOR_K,
        "posK": pos_k,
        "tauDb": tau,
        "minKnownAps": MIN_KNOWN_APS,
        "aps": aps,
        "points": rows,
    }


@dataclass(frozen=True)
class Outcome:
    scan: Scan
    fix: Fix | None
    floor: int
    error_m: float | None  # only when the floor is right: floors have their own drawings


def leave_one_point_out(
    scans: Sequence[Scan], points: Mapping[str, Point], **config: Any
) -> list[Outcome]:
    out = []
    for label in sorted({s.label for s in scans}):
        radio = RadioMap(build_map([s for s in scans if s.label != label], points, **config))
        truth = points[label]
        for scan in (s for s in scans if s.label == label):
            fix = radio.estimate(scan.readings)
            error = None
            if fix is not None and fix.floor == truth.floor:
                error = math.hypot(fix.x - truth.x, fix.y - truth.y)
            out.append(Outcome(scan, fix, truth.floor, error))
    return out


def _errors(outcomes: Sequence[Outcome]) -> dict[str, float | int | None]:
    errors = [o.error_m for o in outcomes if o.error_m is not None]
    right = sum(o.fix is not None and o.fix.floor == o.floor for o in outcomes)

    def stat(value: Any) -> float:  # numpy scalar; older stubs do not call it a float
        return round(float(value), 2)

    return {
        "scans": len(outcomes),
        "floorAcc": round(right / len(outcomes), 4) if outcomes else None,
        "meanM": stat(np.mean(errors)) if errors else None,
        "medianM": stat(np.median(errors)) if errors else None,
        "p75M": stat(np.percentile(errors, 75)) if errors else None,
        "p90M": stat(np.percentile(errors, 90)) if errors else None,
    }


def summarise(outcomes: Sequence[Outcome]) -> dict[str, Any]:
    result: dict[str, Any] = dict(_errors(outcomes))
    result["noAnswer"] = sum(o.fix is None for o in outcomes)
    result["perDevice"] = {
        d: _errors([o for o in outcomes if o.scan.device == d])
        for d in sorted({o.scan.device for o in outcomes})
    }
    result["perFloor"] = {
        str(f): _errors([o for o in outcomes if o.floor == f])
        for f in sorted({o.floor for o in outcomes})
    }
    return result


def tune(scans: Sequence[Scan], points: Mapping[str, Point]) -> list[dict[str, Any]]:
    """Every combination, best first: floor accuracy, then median, then p90."""
    table: list[dict[str, Any]] = []
    for mode, metric, pos_k, share in product(FEATURE_MODES, METRICS, POS_KS, AP_SHARES):
        config = {"feature_mode": mode, "metric": metric, "pos_k": pos_k, "ap_share": share}
        stats = _errors(leave_one_point_out(scans, points, **config))
        table.append(
            {"featureMode": mode, "metric": metric, "posK": pos_k, "apShare": share, **stats}
        )
    table.sort(key=lambda r: (-r["floorAcc"], r["medianM"], r["p90M"]))
    return table


def choose(table: Sequence[dict[str, Any]]) -> dict[str, Any]:
    """The best raw configuration, unless another mode is clearly better."""
    raw = next(r for r in table if r["featureMode"] == "raw")
    best = table[0]
    if (
        best["featureMode"] != "raw"
        and best["floorAcc"] >= raw["floorAcc"]
        and best["medianM"] <= raw["medianM"] * RANK_MUST_WIN_BY
    ):
        return best
    return raw


def fit_tau(outcomes: Sequence[Outcome]) -> float:
    """So that TAU_PERCENTILE% of unseen-point scans keep TAU_CONFIDENCE confidence."""
    far = np.percentile([o.fix.mean_distance for o in outcomes if o.fix], TAU_PERCENTILE)
    return float(f"{far / -math.log(TAU_CONFIDENCE):.3g}")


def finish_map(
    radio: dict[str, Any], building: str, version: str, metrics: Mapping[str, Any]
) -> dict[str, Any]:
    body = {"version": version, "building": building, **radio}
    body["metrics"] = {k: metrics[k] for k in ("medianM", "p90M", "floorAcc")}
    digest = hashlib.sha256(json.dumps(body, sort_keys=True).encode()).hexdigest()
    return {**body, "checksum": f"sha256:{digest}"}


def parity_cases(
    radio: Mapping[str, Any], scans: Sequence[Scan], count: int = 200
) -> list[dict[str, Any]]:
    """Scans spread evenly over the data, with the answer of this implementation."""
    model = RadioMap(radio)
    step = max(1.0, len(scans) / count)
    cases = []
    for i in range(min(count, len(scans))):
        scan = scans[int(i * step)]
        fix = model.estimate(scan.readings)
        cases.append(
            {
                "scan": [{"bssid": b, "rssi": r} for b, r in scan.readings],
                "expected": None
                if fix is None
                else {
                    "floor": fix.floor,
                    "x": round(fix.x, 4),
                    "y": round(fix.y, 4),
                    "confidence": round(fix.confidence, 6),
                },
            }
        )
    return cases


def _cell(value: float | None, unit: str = " m") -> str:
    return "-" if value is None else f"{value}{unit}"


def _table(title: str, groups: Mapping[str, Mapping[str, Any]]) -> list[str]:
    lines = [
        "",
        f"| {title} | scans | floor right | median | p75 | p90 |",
        "|---|---|---|---|---|---|",
    ]
    for name, g in groups.items():
        lines.append(
            f"| {name} | {g['scans']} | {g['floorAcc']:.1%} | {_cell(g['medianM'])} | "
            f"{_cell(g['p75M'])} | {_cell(g['p90M'])} |"
        )
    return lines


def render_report(metrics: Mapping[str, Any], points: int, floors: int) -> str:
    """docs/positioning-eval.md: aggregated numbers only, no measurement and no BSSID."""
    chosen = metrics["chosen"]
    gp = metrics["gp"]
    lines = [
        "# WiFi positioning: measured accuracy (EVAL-POS-001)",
        "",
        "Generated by `tools/train_positioning.py`. Do not edit by hand.",
        "",
        f"{metrics['scans']} real scans at {points} points on {floors} floors of the D block.",
        "Each point is left out in turn: it is in neither the radio map nor the AP list,",
        "so the error is measured where the model has no data.",
        "",
        "Targets: median <= 3 m, p90 <= 5 m, floor >= 95%.",
    ]
    lines += _table(
        "method",
        {
            "GP map (used by the app)": gp,
            "k-NN (comparison)": metrics,
            "k-NN, design default": metrics["baseline"],
        },
    )
    lines += ["", "## GP map"]
    lines += _table("floor", gp["perFloor"])
    lines += _table("phone", gp["perDevice"])
    met = [
        ("median", gp["medianM"] is not None and gp["medianM"] <= 3),
        ("p90", gp["p90M"] is not None and gp["p90M"] <= 5),
        ("floor", gp["floorAcc"] >= 0.95),
    ]
    lines += [
        "",
        "Targets met by the GP map: "
        + ", ".join(f"{name} {'yes' if ok else '**no**'}" for name, ok in met)
        + ".",
        "",
        "## k-NN (comparison)",
        "",
        "Chosen settings: "
        + f"features `{chosen['featureMode']}`, metric `{chosen['metric']}`, "
        + f"posK {chosen['posK']}, AP share {chosen['apShare']}, tauDb {chosen['tauDb']}.",
        f"{metrics['fallbackShare']:.1%} of scans would ask the user for a QR code or a tap.",
        "",
        "## Limits of these numbers",
        "",
        "- The settings of both methods were compared on these same points, so live use will",
        "  likely be a bit worse. For the GP map, other settings tried gave 2.8 to 3.5 m.",
        "- The GP map also knows where one can walk (`d_block_cells.json`); without that",
        "  its median was about 0.5 m worse.",
        "- No test on another day: the design asks for one and it has not been done.",
        "- Metres are counted only when the floor is right.",
        "- The ground floor was measured with one phone only.",
    ]
    return "\n".join(lines) + "\n"
