"""Checking the real WiFi survey (backlog C-05 / S-05).

The Android collector (collector/) writes one CSV per phone with the point label and floor
typed in the field, and EMPTY x and y. This module adds the coordinates from the seed (the
label is a node, a room or a generated corridor point: see `reference_points`) and checks
what S-05 asks: every point has at least 10 fresh scans, nothing is mislabelled, nothing
looks copied. The checked file has the same columns as the synthetic one, so the k-NN code
(C-10) reads both with `synthetic.read_csv`.

Only access-point addresses and signal strengths are stored: no personal data.
"""

import csv
import re
from collections import defaultdict
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from app.positioning.synthetic import COLUMNS, reference_points

MIN_SCANS = 10
_BSSID = re.compile(r"[0-9A-F]{2}(:[0-9A-F]{2}){5}")
_TS = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z")


@dataclass(frozen=True)
class SurveyRow:
    point_label: str
    floor: int
    x: float | None
    y: float | None
    ts: str
    device: str
    bssid: str
    ssid: str
    rssi: int
    freq: int


@dataclass
class SurveyReport:
    rows: int = 0
    points: int = 0
    devices: list[str] = field(default_factory=list)
    scans_per_point: dict[str, int] = field(default_factory=dict)
    problems: list[str] = field(default_factory=list)  # each one must be fixed before S-05 is done

    @property
    def ok(self) -> bool:
        return not self.problems


def load_raw(path: Path) -> list[SurveyRow]:
    """Read a collector file (x and y may be empty)."""
    # utf-8-sig: Excel and Notepad may put an invisible mark at the start of the file.
    with path.open(newline="", encoding="utf-8-sig") as handle:
        reader = csv.DictReader(handle)
        if reader.fieldnames is None:
            raise ValueError(f"{path.name}: the file is empty")
        if tuple(reader.fieldnames) != COLUMNS:
            raise ValueError(f"{path.name}: expected columns {COLUMNS}, got {reader.fieldnames}")
        rows = []
        for number, raw in enumerate(reader, start=2):
            if None in raw.values() or None in raw:
                raise ValueError(
                    f"{path.name} line {number}: the row is incomplete (file cut off?)"
                )
            try:
                rows.append(
                    SurveyRow(
                        point_label=raw["point_label"],
                        floor=int(raw["floor"]),
                        x=float(raw["x"]) if raw["x"] else None,
                        y=float(raw["y"]) if raw["y"] else None,
                        ts=raw["ts"],
                        device=raw["device"],
                        bssid=raw["bssid"],
                        ssid=raw["ssid"],
                        rssi=int(raw["rssi"]),
                        freq=int(raw["freq"]),
                    )
                )
            except (ValueError, TypeError) as error:
                raise ValueError(f"{path.name} line {number}: {error}") from error
    return rows


def dedupe(rows: list[SurveyRow]) -> tuple[list[SurveyRow], int]:
    """Drop rows that are exactly the same as an earlier row (the same export merged twice).
    Two rows with the same scan and access point but a DIFFERENT signal stay: `check` reports them."""
    seen: set[SurveyRow] = set()
    kept = []
    for row in rows:
        if row not in seen:
            seen.add(row)
            kept.append(row)
    return kept, len(rows) - len(kept)


def complete(rows: list[SurveyRow], seed: dict[str, Any]) -> list[SurveyRow]:
    """Fill x and y from the seed by point label. Unknown labels keep their (empty) x and y."""
    known = {(p.label, p.floor): p for p in reference_points(seed)}
    done = []
    for row in rows:
        point = known.get((row.point_label, row.floor))
        if point is not None and (row.x is None or row.y is None):
            row = SurveyRow(**{**row.__dict__, "x": point.x, "y": point.y})
        done.append(row)
    return done


def check(rows: list[SurveyRow], seed: dict[str, Any], min_scans: int = MIN_SCANS) -> SurveyReport:
    report = SurveyReport(rows=len(rows))
    if not rows:
        report.problems.append("the file has no rows")
        return report
    points = {p.label: p for p in reference_points(seed)}

    scans: dict[str, set[tuple[str, str]]] = defaultdict(set)
    vectors: dict[tuple[str, str, str], dict[str, int]] = defaultdict(dict)
    seen: set[tuple[str, str, str, str]] = set()
    for row in rows:
        scans[row.point_label].add((row.device, row.ts))
        vectors[(row.point_label, row.device, row.ts)][row.bssid] = row.rssi
        key = (row.point_label, row.device, row.ts, row.bssid)
        if key in seen:
            report.problems.append(f"{row.point_label}: {row.bssid} listed twice in one scan")
        seen.add(key)

    for label in sorted(scans):
        point = points.get(label)
        if point is None:
            report.problems.append(f"unknown point label {label!r}: not a node or room of the seed")
        elif {r.floor for r in rows if r.point_label == label} != {point.floor}:
            report.problems.append(
                f"{label}: floor does not match the seed (should be {point.floor})"
            )
        count = len(scans[label])
        report.scans_per_point[label] = count
        if count < min_scans:
            report.problems.append(f"{label}: only {count} scans, need {min_scans}")
        own = [v for (lab, _, _), v in vectors.items() if lab == label]
        if count >= 3 and all(v == own[0] for v in own):
            report.problems.append(f"{label}: every scan is identical (a cached scan copied?)")

    bad = 0
    for row in rows:
        ok = (
            _BSSID.fullmatch(row.bssid)
            and _TS.fullmatch(row.ts)
            and -100 <= row.rssi <= -1
            and 2400 <= row.freq <= 7200
        )
        if not ok:
            bad += 1
            if bad <= 5:
                report.problems.append(f"bad value in {row.point_label} {row.bssid} {row.ts}")
    if bad > 5:
        report.problems.append(f"... and {bad - 5} more rows with bad values")

    report.points = len(scans)
    report.devices = sorted({r.device for r in rows})
    return report


def write_checked(rows: list[SurveyRow], path: Path) -> None:
    """Write the final file. Refuses empty coordinates and a SYNTHETIC name (real data only)."""
    if "SYNTHETIC" in path.name.upper():
        raise ValueError("real survey data must not have SYNTHETIC in the file name")
    if any(r.x is None or r.y is None for r in rows):
        raise ValueError("some rows have no coordinates: fix the unknown point labels first")
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle)
        writer.writerow(COLUMNS)
        for r in rows:
            writer.writerow(
                [r.point_label, r.floor, r.x, r.y, r.ts, r.device, r.bssid, r.ssid, r.rssi, r.freq]
            )


def survey_points(seed: dict[str, Any]) -> list[tuple[str, int, float, float]]:
    """The labels to put on the plan: (label, floor, x, y), by floor then label."""
    return sorted(
        ((p.label, p.floor, p.x, p.y) for p in reference_points(seed)),
        key=lambda t: (t[1], t[0]),
    )
