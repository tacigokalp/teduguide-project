"""C-03: fake WiFi fingerprints (SYNTHETIC data, never for reported accuracy)."""

import json
import math
import re
import statistics
import subprocess
import sys
from collections import defaultdict
from itertools import pairwise
from pathlib import Path

import pytest

from app.positioning.synthetic import (
    COLUMNS,
    DEVICES,
    FLOOR_HEIGHT_M,
    FLOOR_LOSS_DB,
    MAX_DBM,
    MIN_HEARD_DBM,
    NOISE_SIGMA_DB,
    SCANS_PER_POINT,
    STEP_M,
    Reading,
    access_points,
    expected_rssi,
    generate,
    read_csv,
    reference_points,
    write_csv,
)

ROOT = Path(__file__).resolve().parents[2]
SEED = json.loads((ROOT / "data" / "seed" / "fake_d_block.json").read_text(encoding="utf-8"))
READINGS = generate(SEED)


def test_columns_are_those_of_the_real_survey():
    # Project.md section C9 step 6; the collector app (C-05) writes the same header.
    assert COLUMNS == (
        "point_label",
        "floor",
        "x",
        "y",
        "ts",
        "device",
        "bssid",
        "ssid",
        "rssi",
        "freq",
    )


def test_formula_of_the_guide():
    # rssi = -40 - 10 * 3 * log10(distance)
    assert expected_rssi(1.0) == -40
    assert expected_rssi(10.0) == pytest.approx(-70)
    assert expected_rssi(100.0) == pytest.approx(-100)
    assert expected_rssi(0.2) == -40  # closer than 1 m is treated as 1 m
    assert expected_rssi(10.0, loss_db=12) == pytest.approx(-82)


def test_everything_says_synthetic():
    assert {r.ssid for r in READINGS} == {"SYNTHETIC"}
    assert all(r.device.startswith("SYNTHETIC") for r in READINGS)


def test_file_name_must_contain_synthetic(tmp_path):
    with pytest.raises(ValueError, match="SYNTHETIC"):
        write_csv(READINGS[:5], tmp_path / "fingerprints.csv")
    write_csv(READINGS[:5], tmp_path / "SYNTHETIC_x.csv")  # allowed


def test_csv_round_trip(tmp_path):
    path = tmp_path / "SYNTHETIC_round.csv"
    write_csv(READINGS, path)
    assert path.read_text(encoding="utf-8").splitlines()[0] == ",".join(COLUMNS)
    assert read_csv(path) == READINGS


def test_reader_rejects_a_wrong_header(tmp_path):
    path = tmp_path / "SYNTHETIC_bad.csv"
    path.write_text("point,rssi\nA,-50\n", encoding="utf-8")
    with pytest.raises(ValueError, match="columns"):
        read_csv(path)


def test_every_node_and_room_is_a_reference_point_on_all_floors():
    labels = {p.label for p in reference_points(SEED)}
    assert {n["ref"] for n in SEED["nodes"]} <= labels
    assert {loc["code"] for loc in SEED["locations"]} <= labels
    assert {p.floor for p in reference_points(SEED)} == {f["level"] for f in SEED["floors"]}
    assert len(labels) == len(reference_points(SEED))  # labels are unique


def test_corridor_points_are_at_most_3_m_apart():
    corridor = sorted(p.x for p in reference_points(SEED) if p.floor == 0 and p.y == 15.0)
    gaps = [b - a for a, b in pairwise(corridor)]
    assert corridor[0] == 6.0 and corridor[-1] == 54.0
    assert max(gaps) <= STEP_M + 1e-9


def test_at_least_10_scans_per_point_and_two_phones():
    scans: dict[tuple[str, str], set[str]] = defaultdict(set)
    for r in READINGS:
        scans[(r.point_label, r.device)].add(r.ts)
    assert {label for label, _ in scans} == {p.label for p in reference_points(SEED)}
    assert {device for _, device in scans} == {name for name, _ in DEVICES}
    assert min(len(ts) for ts in scans.values()) >= SCANS_PER_POINT
    # one timestamp = one scan: no two points share it
    owners: dict[str, set[str]] = defaultdict(set)
    for r in READINGS:
        owners[r.ts].add(r.point_label)
    assert all(len(v) == 1 for v in owners.values())


def test_values_look_like_real_wifi():
    macs = {r.bssid for r in READINGS}
    assert all(re.fullmatch(r"([0-9A-F]{2}:){5}[0-9A-F]{2}", m) for m in macs)
    assert all(int(m[:2], 16) & 0b10 for m in macs)  # locally administered: not a real vendor
    assert {r.freq for r in READINGS} <= {2437, 5180}
    assert all(MIN_HEARD_DBM <= r.rssi <= MAX_DBM for r in READINGS)
    assert all(isinstance(r.rssi, int) for r in READINGS)
    assert macs <= {ap.bssid for ap in access_points(SEED)}


def test_same_seed_same_data_other_seed_other_data():
    assert generate(SEED, rng_seed=42) == READINGS
    assert generate(SEED, rng_seed=43) != READINGS


def _readings_of(point: str, device: str, ap_index: int = 0) -> list[Reading]:
    bssid = access_points(SEED)[ap_index].bssid
    return [
        r for r in READINGS if r.point_label == point and r.device == device and r.bssid == bssid
    ]


def test_signal_follows_the_formula_on_average():
    # Phone A has no offset. Many scans, so the noise averages out. Take the scans
    # facing the AP (it is not behind the body) and a place where nothing is cut off.
    many = generate(SEED, rng_seed=1, scans_per_point=400)
    ap = access_points(SEED)[0]  # floor 0, x=10, y=12
    point = next(p for p in reference_points(SEED) if p.label == "D0-C1")  # (6, 15), floor 0
    values = [
        r.rssi
        for r in many
        if r.point_label == point.label and r.device == "SYNTHETIC-phone-A" and r.bssid == ap.bssid
    ]
    facing_ap = values[: len(values) // 2]  # the AP is at larger x: first half faces +x
    distance = math.hypot(ap.x - point.x, ap.y - point.y)
    assert statistics.mean(facing_ap) == pytest.approx(expected_rssi(distance), abs=1.0)
    assert statistics.stdev(facing_ap) == pytest.approx(NOISE_SIGMA_DB, abs=1.0)


def test_other_floors_are_weaker_by_the_floor_loss():
    many = generate(SEED, rng_seed=2, scans_per_point=300)
    point = next(p for p in reference_points(SEED) if p.label == "D0-C2")  # (30, 15), floor 0
    same = access_points(SEED)[1]  # floor 0, x=25, y=18
    above = next(
        ap for ap in access_points(SEED) if ap.floor == 1 and (ap.x, ap.y) == (same.x, same.y)
    )

    def mean_rssi(ap):
        return statistics.mean(
            r.rssi
            for r in many
            if r.point_label == point.label
            and r.device == "SYNTHETIC-phone-A"
            and r.bssid == ap.bssid
        )

    # Same x, y: only the height (3.5 m) and the 12 dB floor loss differ.
    horizontal = math.hypot(same.x - point.x, same.y - point.y)
    slanted = math.sqrt(horizontal**2 + FLOOR_HEIGHT_M**2)
    expected_gap = expected_rssi(horizontal) - expected_rssi(slanted, FLOOR_LOSS_DB)
    assert mean_rssi(same) - mean_rssi(above) == pytest.approx(expected_gap, abs=1.5)


def test_second_phone_hears_weaker():
    # Compare the two phones only where nothing is cut off at -90 dBm: access points
    # on the same floor within 12 m. (Chosen by position, not by signal, so no bias.)
    ap_at = {ap.bssid: ap for ap in access_points(SEED)}
    by_key: dict[tuple[str, str, str], list[int]] = defaultdict(list)
    for r in READINGS:
        ap = ap_at[r.bssid]
        if ap.floor == r.floor and math.hypot(ap.x - r.x, ap.y - r.y) <= 12:
            by_key[(r.point_label, r.bssid, r.device)].append(r.rssi)
    gaps = [
        statistics.mean(v) - statistics.mean(by_key[(p, b, "SYNTHETIC-phone-B")])
        for (p, b, d), v in by_key.items()
        if d == "SYNTHETIC-phone-A"
    ]
    assert len(gaps) > 50
    assert statistics.mean(gaps) == pytest.approx(4.0, abs=0.5)


def test_different_places_have_different_fingerprints():
    """If every point looked the same, no model could learn from this data."""

    def fingerprint(label: str) -> dict[str, float]:
        by_ap: dict[str, list[int]] = defaultdict(list)
        for r in READINGS:
            if r.point_label == label and r.device == "SYNTHETIC-phone-A":
                by_ap[r.bssid].append(r.rssi)
        return {bssid: statistics.mean(v) for bssid, v in by_ap.items()}

    west, east, upstairs = fingerprint("D0-C1"), fingerprint("D0-C3"), fingerprint("D2-C1")
    for other in (east, upstairs):
        shared = west.keys() & other.keys()
        gap = max(abs(west[b] - other[b]) for b in shared)
        assert gap > 10  # dB


@pytest.mark.parametrize("scans", [0, -3])
def test_zero_or_negative_scans_are_refused(scans):
    with pytest.raises(ValueError, match="at least 1"):
        generate(SEED, scans_per_point=scans)


def test_command_line_gives_a_clear_error_and_writes_nothing(tmp_path):
    script = str(ROOT / "tools" / "make_synthetic_fingerprints.py")
    for args, expected in (
        (["--out", str(tmp_path / "SYNTHETIC_a.csv"), "--scans", "0"], "at least 1"),
        (["--out", str(tmp_path / "plain.csv")], "SYNTHETIC"),
        (
            ["--out", str(tmp_path / "SYNTHETIC_b.csv"), "--file", str(tmp_path / "nope.json")],
            "nope",
        ),
    ):
        done = subprocess.run(
            [sys.executable, script, *args], capture_output=True, text=True, check=False
        )
        assert done.returncode == 2, args  # argparse's "wrong usage" code
        assert expected in done.stderr
        assert "Traceback" not in done.stderr
    assert list(tmp_path.iterdir()) == []


def test_command_line_script_writes_the_file(tmp_path):
    out = tmp_path / "SYNTHETIC_cli.csv"
    done = subprocess.run(
        [
            sys.executable,
            str(ROOT / "tools" / "make_synthetic_fingerprints.py"),
            "--out",
            str(out),
            "--scans",
            "10",
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    assert done.returncode == 0, done.stderr
    assert "never report accuracy" in done.stdout
    assert read_csv(out) == READINGS
