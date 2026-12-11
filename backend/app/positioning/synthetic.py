"""Fake WiFi fingerprints to build the positioning pipeline (step C-03).

The real survey (C-05, S-05) needs the campus, a phone app and IT approval. Until
then this module makes measurements that LOOK like the real ones, in the same CSV
format, so the k-NN training code (C-10) can be written and tried.

    !!  SYNTHETIC DATA. NEVER report accuracy, error or any other number
    !!  measured on it as if it were real. The file name, the device name and the
    !!  SSID all say SYNTHETIC on purpose (Test Plan: test-data policy).

Signal model (Project.md section C9, step 8), distance d in metres:

    rssi = -40 - 10 * n * log10(d) + noise      n = 3, noise ~ Normal(0, 4 dB)

Extra assumptions, so that the data behaves like a real building:
  - the distance is 3D (a floor is 3.5 m high) and never below 1 m;
  - every floor between phone and access point costs 12 dB;
  - the person's body blocks access points behind them (-4 dB) in the scans taken
    facing the other way ("turn around and scan again");
  - a second phone model hears everything 4 dB weaker;
  - nothing below -90 dBm is heard.
All numbers are guesses. Change them here, not in the callers.
"""

import csv
import math
import random
from dataclasses import astuple, dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

COLUMNS = ("point_label", "floor", "x", "y", "ts", "device", "bssid", "ssid", "rssi", "freq")

REF_DBM = -40.0  # signal at 1 m
PATH_LOSS_N = 3.0
NOISE_SIGMA_DB = 4.0
FLOOR_HEIGHT_M = 3.5
FLOOR_LOSS_DB = 12.0
BODY_LOSS_DB = 4.0
MIN_HEARD_DBM = -90
MAX_DBM = -30
STEP_M = 3.0  # reference point every 3 m in corridors (Project.md C9 step 4)
MIN_GAP_M = 1.0  # no extra corridor point this close to an existing one
SCANS_PER_POINT = 10  # per device; Project.md C9 step 5 asks for at least 10
DEVICES: tuple[tuple[str, float], ...] = (
    ("SYNTHETIC-phone-A", 0.0),
    ("SYNTHETIC-phone-B", -4.0),  # name, offset in dB
)
SSID = "SYNTHETIC"
START = datetime(2026, 12, 1, 9, 0, 0, tzinfo=UTC)
_AP_X = (10.0, 25.0, 40.0, 55.0)
_AP_Y = (12.0, 18.0)


@dataclass(frozen=True)
class ReferencePoint:
    label: str
    floor: int
    x: float
    y: float


@dataclass(frozen=True)
class AccessPoint:
    bssid: str
    floor: int
    x: float
    y: float
    freq: int


@dataclass(frozen=True)
class Reading:
    """One access point heard in one scan: one CSV row."""

    point_label: str
    floor: int
    x: float
    y: float
    ts: str
    device: str
    bssid: str
    ssid: str
    rssi: int
    freq: int


def expected_rssi(distance_m: float, loss_db: float = 0.0) -> float:
    """The noise-free signal at a distance (at least 1 m)."""
    return REF_DBM - 10 * PATH_LOSS_N * math.log10(max(distance_m, 1.0)) - loss_db


def reference_points(seed: dict[str, Any]) -> list[ReferencePoint]:
    """Where the (imaginary) surveyor stands: nodes, rooms and a point every 3 m of corridor."""
    points: list[ReferencePoint] = []
    nodes = {n["ref"]: n for n in seed["nodes"]}
    for node in seed["nodes"]:
        points.append(ReferencePoint(node["ref"], node["level"], node["x"], node["y"]))
    for loc in seed["locations"]:
        if "x" in loc and "y" in loc:
            points.append(ReferencePoint(loc["code"], loc["level"], loc["x"], loc["y"]))

    building = seed["building"]["code"]
    counter: dict[int, int] = {}
    for edge in seed["edges"]:
        a, b = nodes[edge["a"]], nodes[edge["b"]]
        if a["level"] != b["level"]:
            continue  # stairs and lifts are not walked in a straight line
        level = a["level"]
        length = math.hypot(b["x"] - a["x"], b["y"] - a["y"])
        steps = math.ceil(length / STEP_M)
        for k in range(1, steps):
            x = a["x"] + (b["x"] - a["x"]) * k / steps
            y = a["y"] + (b["y"] - a["y"]) * k / steps
            if any(p.floor == level and math.hypot(p.x - x, p.y - y) < MIN_GAP_M for p in points):
                continue
            counter[level] = counter.get(level, 0) + 1
            points.append(ReferencePoint(f"{building}{level}-P{counter[level]:02d}", level, x, y))
    return points


def access_points(seed: dict[str, Any]) -> list[AccessPoint]:
    """Four imaginary access points per floor. BSSIDs start with 02:53:59:4E ("SYN"):
    the 02 bit marks a locally administered address, so none is a real vendor's."""
    aps: list[AccessPoint] = []
    for floor in seed["floors"]:
        level = floor["level"]
        for i, x in enumerate(_AP_X):
            bssid = f"02:53:59:4E:{level & 0xFF:02X}:{i:02X}"
            freq = 2437 if i % 2 == 0 else 5180
            aps.append(AccessPoint(bssid, level, x, _AP_Y[i % 2], freq))
    return aps


def _signal(
    rng: random.Random,
    point: ReferencePoint,
    ap: AccessPoint,
    device_offset: float,
    facing: int,
) -> int | None:
    """One noisy reading, or None when the access point is too weak to be heard."""
    dz = (ap.floor - point.floor) * FLOOR_HEIGHT_M
    distance = math.sqrt((ap.x - point.x) ** 2 + (ap.y - point.y) ** 2 + dz**2)
    loss = FLOOR_LOSS_DB * abs(ap.floor - point.floor)
    if (ap.x - point.x) * facing < 0:  # the body is in the way
        loss += BODY_LOSS_DB
    rssi = expected_rssi(distance, loss) + device_offset + rng.gauss(0.0, NOISE_SIGMA_DB)
    value = round(min(rssi, MAX_DBM))
    return value if value >= MIN_HEARD_DBM else None


def generate(
    seed: dict[str, Any], rng_seed: int = 42, scans_per_point: int = SCANS_PER_POINT
) -> list[Reading]:
    """Fake readings for every reference point. The same rng_seed gives the same data."""
    if scans_per_point < 1:
        raise ValueError(f"scans_per_point must be at least 1, got {scans_per_point}")
    rng = random.Random(rng_seed)
    aps = access_points(seed)
    readings: list[Reading] = []
    scan_no = 0
    for point in reference_points(seed):
        for device, offset in DEVICES:
            for i in range(scans_per_point):
                facing = 1 if i < scans_per_point / 2 else -1  # turn around half-way
                ts = (START + timedelta(seconds=scan_no)).strftime("%Y-%m-%dT%H:%M:%SZ")
                scan_no += 1
                for ap in aps:
                    rssi = _signal(rng, point, ap, offset, facing)
                    if rssi is not None:
                        readings.append(
                            Reading(
                                point.label,
                                point.floor,
                                point.x,
                                point.y,
                                ts,
                                device,
                                ap.bssid,
                                SSID,
                                rssi,
                                ap.freq,
                            )
                        )
    return readings


def write_csv(readings: list[Reading], path: Path) -> None:
    """Write the CSV. Refuses a file name without SYNTHETIC, so fake data cannot be mistaken."""
    if "SYNTHETIC" not in path.name:
        raise ValueError(f"synthetic data must have SYNTHETIC in the file name, got {path.name!r}")
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(COLUMNS)
        writer.writerows(astuple(r) for r in readings)


def read_csv(path: Path) -> list[Reading]:
    """Read a fingerprint CSV (synthetic or real: same columns)."""
    with path.open(newline="", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        if tuple(reader.fieldnames or ()) != COLUMNS:
            raise ValueError(f"expected columns {COLUMNS}, got {reader.fieldnames}")
        return [
            Reading(
                row["point_label"],
                int(row["floor"]),
                float(row["x"]),
                float(row["y"]),
                row["ts"],
                row["device"],
                row["bssid"],
                row["ssid"],
                int(row["rssi"]),
                int(row["freq"]),
            )
            for row in reader
        ]
