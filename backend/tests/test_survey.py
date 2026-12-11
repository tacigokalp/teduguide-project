"""C-05 / S-05: checking the files the collector app writes."""

import csv
import json
import random
import subprocess
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from app.positioning.survey import (
    check,
    complete,
    dedupe,
    load_raw,
    survey_points,
    write_checked,
)
from app.positioning.synthetic import COLUMNS, read_csv

ROOT = Path(__file__).resolve().parents[2]
SEED = json.loads((ROOT / "data" / "seed" / "fake_d_block.json").read_text(encoding="utf-8"))

# The exact line the Android app writes (same text as in SurveyCsvTest.kt): if one side changes
# the format, one of the two tests fails.
KOTLIN_LINE = "D0-C1,0,,,2025-12-01T09:00:00Z,Google Pixel 7,AA:BB:CC:DD:EE:FF,,-62,2437"
HEADER = ",".join(COLUMNS)
APS = [f"AA:BB:CC:DD:EE:{i:02X}" for i in range(6)]


def scans(label: str, count: int, floor: int = 0, device: str = "Phone A", seed: int = 1):
    """What the app writes for one point: `count` scans, each with every access point."""
    rng = random.Random(seed)
    start = datetime(2026, 12, 14, 10, 0, tzinfo=UTC)
    lines = []
    for i in range(count):
        ts = (start + timedelta(seconds=i + 1)).strftime("%Y-%m-%dT%H:%M:%SZ")
        for ap in APS:
            rssi = -50 - APS.index(ap) * 5 + rng.randint(-3, 3)
            lines.append(f"{label},{floor},,,{ts},{device},{ap},,{rssi},2437")
    return lines


def write(tmp_path: Path, lines: list[str], name: str = "phone.csv") -> Path:
    path = tmp_path / name
    path.write_text(HEADER + "\n" + "\n".join(lines) + "\n", encoding="utf-8")
    return path


def run_check(tmp_path: Path, lines: list[str], min_scans: int = 10):
    rows = complete(load_raw(write(tmp_path, lines)), SEED)
    return rows, check(rows, SEED, min_scans)


# ------------------------------------------------------------------ the file format
def test_the_line_the_app_writes_is_read_back(tmp_path):
    rows = load_raw(write(tmp_path, [KOTLIN_LINE]))
    row = rows[0]
    assert (row.point_label, row.floor, row.x, row.y) == ("D0-C1", 0, None, None)
    assert (row.device, row.bssid, row.ssid, row.rssi, row.freq) == (
        "Google Pixel 7", "AA:BB:CC:DD:EE:FF", "", -62, 2437,
    )  # fmt: skip


def test_coordinates_come_from_the_seed_by_label():
    rows = complete(load_raw_text([KOTLIN_LINE]), SEED)
    assert (rows[0].x, rows[0].y) == (6.0, 15.0)  # node D0-C1 of the seed


def load_raw_text(lines: list[str]):
    import tempfile

    with tempfile.TemporaryDirectory() as folder:
        return load_raw(write(Path(folder), lines))


def test_a_wrong_header_or_a_broken_number_is_refused(tmp_path):
    bad = tmp_path / "bad.csv"
    bad.write_text("label,floor\nD0-C1,0\n", encoding="utf-8")
    with pytest.raises(ValueError, match="expected columns"):
        load_raw(bad)
    broken = write(
        tmp_path, ["D0-C1,zero,,,2025-12-01T09:00:00Z,P,AA:BB:CC:DD:EE:FF,,-62,2437"], "b.csv"
    )
    with pytest.raises(ValueError, match="line 2"):
        load_raw(broken)


# ------------------------------------------------------------------------- checking
def test_a_good_survey_passes(tmp_path):
    _, report = run_check(tmp_path, scans("D0-C1", 10) + scans("D0-C2", 12, seed=2))
    assert report.ok, report.problems
    assert (report.points, report.rows) == (2, 22 * len(APS))
    assert report.scans_per_point == {"D0-C1": 10, "D0-C2": 12}
    assert report.devices == ["Phone A"]


def test_too_few_scans_is_a_problem_and_the_limit_is_a_setting(tmp_path):
    lines = scans("D0-C1", 9)
    assert any("only 9 scans" in p for p in run_check(tmp_path, lines)[1].problems)
    assert run_check(tmp_path, lines, min_scans=9)[1].ok


def test_two_phones_count_separately(tmp_path):
    lines = scans("D0-C1", 6, device="Phone A") + scans("D0-C1", 6, device="Phone B", seed=3)
    _, report = run_check(tmp_path, lines)
    assert report.scans_per_point["D0-C1"] == 12  # same seconds, different phones: 12 scans
    assert report.devices == ["Phone A", "Phone B"]


def test_unknown_label_and_wrong_floor_are_found(tmp_path):
    _, report = run_check(tmp_path, scans("D9-XX", 10))
    assert any("unknown point label 'D9-XX'" in p for p in report.problems)
    _, report = run_check(tmp_path, scans("D0-C1", 10, floor=2))
    assert any("floor does not match" in p for p in report.problems)


def test_a_cached_scan_copied_ten_times_is_found(tmp_path):
    one = scans("D0-C1", 1)
    copied = []
    for i in range(10):
        ts = f"2026-12-14T10:00:{i + 1:02d}Z"
        copied += [line.replace("2026-12-14T10:00:01Z", ts) for line in one]
    _, report = run_check(tmp_path, copied)
    assert any("every scan is identical" in p for p in report.problems)


def test_bad_values_and_duplicates_are_found(tmp_path):
    lines = scans("D0-C1", 10)
    lines.append(lines[0])  # the same access point twice in one scan
    lines.append("D0-C1,0,,,2026-12-14T10:00:05Z,Phone A,not-a-mac,,-50,2437")
    lines.append("D0-C1,0,,,2026-12-14T10:00:05Z,Phone A,AA:BB:CC:DD:EE:AA,,+30,2437")
    problems = run_check(tmp_path, lines)[1].problems
    assert any("listed twice" in p for p in problems)
    assert sum("bad value" in p for p in problems) == 2


def test_an_empty_file_is_a_problem(tmp_path):
    assert run_check(tmp_path, [])[1].problems == ["the file has no rows"]


# --------------------------------------------------------------------- the final file
def test_the_checked_file_is_read_by_the_same_reader_as_the_synthetic_one(tmp_path):
    rows, report = run_check(tmp_path, scans("D0-C1", 10) + scans("D0-C2", 10, seed=2))
    assert report.ok
    out = tmp_path / "survey_d0.csv"
    write_checked(rows, out)
    back = read_csv(out)
    assert len(back) == len(rows)
    assert {(r.point_label, r.x, r.y) for r in back} == {
        ("D0-C1", 6.0, 15.0),
        ("D0-C2", 30.0, 15.0),
    }
    with out.open(encoding="utf-8", newline="") as handle:
        assert tuple(next(csv.reader(handle))) == COLUMNS


def test_the_final_file_refuses_missing_coordinates_and_synthetic_names(tmp_path):
    rows = load_raw(write(tmp_path, scans("D9-XX", 1)))  # no seed point: x and y stay empty
    with pytest.raises(ValueError, match="no coordinates"):
        write_checked(rows, tmp_path / "survey.csv")
    good = complete(load_raw(write(tmp_path, scans("D0-C1", 1), "g.csv")), SEED)
    with pytest.raises(ValueError, match="SYNTHETIC"):
        write_checked(good, tmp_path / "SYNTHETIC_x.csv")


def test_the_points_to_survey_include_nodes_rooms_and_corridor_points():
    points = survey_points(SEED)
    labels = {p[0] for p in points}
    assert {"D0-C1", "D232", "D-WC0"} <= labels
    assert any(label.startswith("D0-P") for label in labels)  # a point every 3 m of corridor
    assert len(labels) == len(points)  # no label twice
    assert [p[1] for p in points] == sorted(p[1] for p in points)


# --------------------------------------------------------------------------- the tool
def tool(*args: str):
    script = ROOT / "tools" / "check_survey.py"
    return subprocess.run(
        [sys.executable, str(script), *args], capture_output=True, text=True, check=False
    )


def test_the_command_line_tool(tmp_path):
    good = write(tmp_path, scans("D0-C1", 10))
    out = tmp_path / "survey_ok.csv"
    done = tool(str(good), "--out", str(out))
    assert done.returncode == 0 and "OK" in done.stdout and out.exists()

    short = write(tmp_path, scans("D0-C1", 4), "short.csv")
    bad = tool(str(short))
    assert bad.returncode == 1 and "only 4 scans" in bad.stdout

    listing = tool("--list-points")
    assert listing.returncode == 0 and listing.stdout.startswith("label,floor,x,y")


# ----------------------------------------------- things that really happen with files
def test_a_file_saved_by_excel_with_an_invisible_mark_is_read(tmp_path):
    path = tmp_path / "excel.csv"
    path.write_text("\ufeff" + HEADER + "\n" + KOTLIN_LINE + "\n", encoding="utf-8")
    assert load_raw(path)[0].point_label == "D0-C1"


def test_windows_line_endings_and_blank_lines_are_fine(tmp_path):
    path = tmp_path / "win.csv"
    path.write_bytes((HEADER + "\r\n\r\n" + KOTLIN_LINE + "\r\n\r\n").encode())
    assert len(load_raw(path)) == 1


def test_the_same_export_merged_twice_is_not_double_counted(tmp_path):
    rows = load_raw(write(tmp_path, scans("D0-C1", 10)))
    both, removed = dedupe(rows + rows)
    assert removed == len(rows) and both == rows
    assert check(complete(both, SEED), SEED).ok


def test_dedupe_keeps_two_readings_that_disagree(tmp_path):
    a = scans("D0-C1", 1)[0]
    b = a.rsplit(",", 2)[0] + ",-40,2437"  # same scan and access point, other signal
    rows, removed = dedupe(load_raw(write(tmp_path, [a, b])))
    assert removed == 0 and len(rows) == 2


def test_empty_and_cut_off_files_give_a_clear_message(tmp_path):
    empty = tmp_path / "empty.csv"
    empty.write_text("", encoding="utf-8")
    with pytest.raises(ValueError, match="empty"):
        load_raw(empty)
    cut = write(tmp_path, scans("D0-C1", 1), "cut.csv")
    cut.write_text(cut.read_text(encoding="utf-8")[:-12], encoding="utf-8")
    with pytest.raises(ValueError, match="incomplete"):
        load_raw(cut)


def test_the_tool_prints_a_message_not_a_traceback(tmp_path):
    empty = tmp_path / "empty.csv"
    empty.write_text("", encoding="utf-8")
    done = tool(str(empty))
    assert done.returncode == 1 and "ERROR" in done.stdout and "Traceback" not in done.stderr
    missing = tool(str(tmp_path / "nope.csv"))
    assert missing.returncode == 1 and "Traceback" not in missing.stderr
    twice = write(tmp_path, scans("D0-C1", 10), "t.csv")
    merged = tool(str(twice), str(twice))
    assert merged.returncode == 0 and "identical rows removed" in merged.stdout


def test_each_bad_value_is_found_on_its_own(tmp_path):
    base = scans("D0-C1", 10)
    ts = "2026-12-14T10:00:05Z"
    bad_rows = {
        "freq": f"D0-C1,0,,,{ts},Phone A,AA:BB:CC:DD:EE:AA,,-50,100",
        "ts": "D0-C1,0,,,14.12.2026 10:00,Phone A,AA:BB:CC:DD:EE:AB,,-50,2437",
        "bssid": f"D0-C1,0,,,{ts},Phone A,aa:bb:cc:dd:ee:ac,,-50,2437",  # lower case: the app writes upper case
        "rssi": f"D0-C1,0,,,{ts},Phone A,AA:BB:CC:DD:EE:AD,,0,2437",
        "rssi_too_low": f"D0-C1,0,,,{ts},Phone A,AA:BB:CC:DD:EE:AE,,-150,2437",
    }
    for name, line in bad_rows.items():
        problems = run_check(tmp_path, [*base, line])[1].problems
        assert any("bad value" in p for p in problems), name


def test_the_default_limit_is_ten_scans(tmp_path):
    """The tool's own default, not a limit passed by the test."""
    nine = tool(str(write(tmp_path, scans("D0-C1", 9), "nine.csv")))
    ten = tool(str(write(tmp_path, scans("D0-C1", 10), "ten.csv")))
    assert (nine.returncode, ten.returncode) == (1, 0)
