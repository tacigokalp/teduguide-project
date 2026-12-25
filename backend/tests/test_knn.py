"""UT-POS-002: the k-NN pipeline (C-10) on small hand-made data.

No real measurement is used here; every expected number can be checked by hand.
"""

import importlib.util
import json
import math
from pathlib import Path

import pytest

from app.positioning.knn import (
    MIN_ERROR_M,
    RadioMap,
    distances,
    scan_vector,
    to_features,
)
from app.positioning.survey import SurveyRow
from app.positioning.train import (
    Point,
    Scan,
    ap_universe,
    build_map,
    choose,
    finish_map,
    fit_tau,
    group_scans,
    leave_one_point_out,
    load_points,
    parity_cases,
    summarise,
)

ROOT = Path(__file__).resolve().parents[2]
APS = ["aa:00", "bb:00", "cc:00"]


def radio(points, **changes):
    data = {
        "featureMode": "raw",
        "metric": "euclidean",
        "missingDbm": -100,
        "floorK": 5,
        "posK": 3,
        "tauDb": 15.0,
        "minKnownAps": 3,
        "aps": APS,
        "points": [{"f": f, "x": x, "y": y, "v": v} for f, x, y, v in points],
    }
    return RadioMap({**data, **changes})


def scan(*values):
    return list(zip(APS, values, strict=False))


def test_scan_vector_rules():
    slots = {"aa:00": 0, "bb:00": 1, "cc:00": 2}
    heard = [("AA:00", -70), ("aa:00", -50), ("bb:00", -91), ("zz:00", -10)]
    # upper case matches, the stronger of two wins, weaker than -90 and unknown APs are ignored
    assert list(scan_vector(heard, slots)) == [-50, -100, -100]
    assert list(scan_vector([("cc:00", -90)], slots)) == [-100, -100, -90]
    assert list(scan_vector([("BB:00", -55)], slots)) == [-100, -55, -100]


def test_rank_features():
    vector = scan_vector([("a", -80), ("b", -40), ("c", -80)], {"a": 0, "b": 1, "c": 2, "d": 3})
    assert list(to_features(vector, "rank")) == [1, 3, 1, 0]
    assert to_features(vector, "raw") is vector
    with pytest.raises(ValueError):
        to_features(vector, "other")


def test_distances_of_each_metric():
    query = scan_vector([("a", -60)], {"a": 0, "b": 1})
    points = to_features(scan_vector([("b", -70)], {"a": 0, "b": 1}), "raw").reshape(1, 2)
    assert distances(query, points, "euclidean")[0] == pytest.approx(math.hypot(40, 30))
    assert distances(query, points, "manhattan")[0] == pytest.approx(70)
    assert distances(query, points, "cosine")[0] == pytest.approx(1.0)  # nothing in common
    assert distances(query, query.reshape(1, 2), "cosine")[0] == pytest.approx(0.0)
    with pytest.raises(ValueError):
        distances(query, points, "other")


def test_no_answer_with_too_few_known_access_points():
    model = radio([(0, 0, 0, [-50, -60, -70])])
    assert model.estimate(scan(-50, -60)) is None
    assert model.estimate([("zz:00", -40), *scan(-50, -60)]) is None
    assert model.estimate(scan(-50, -60, -70)) is not None


def test_position_is_the_weighted_mean_of_the_nearest_points():
    model = radio(
        [(0, 0, 0, [-50, -60, -70]), (0, 10, 0, [-50, -60, -74]), (0, 99, 9, [-90, -90, -40])],
        posK=2,
    )
    fix = model.estimate(scan(-50, -60, -71))  # distances 1 and 3
    assert fix is not None
    assert fix.floor == 0
    assert fix.x == pytest.approx(2.5, abs=1e-4)
    assert fix.y == 0
    assert fix.mean_distance == pytest.approx(2.0)
    assert fix.confidence == pytest.approx(math.exp(-2 / 15) * 0.5)  # 3 of 6 APs
    assert fix.error_m == pytest.approx(math.sqrt(0.75 * 2.5**2 + 0.25 * 7.5**2), abs=1e-4)
    assert not fix.fallback_required


def test_far_from_everything_asks_for_fallback_and_error_has_a_floor():
    model = radio([(0, 5, 5, [-40, -40, -40])], tauDb=5.0)
    fix = model.estimate(scan(-80, -80, -80))
    assert fix is not None
    assert fix.error_m == MIN_ERROR_M
    assert fix.fallback_required


def test_floor_vote_beats_the_single_nearest_point():
    model = radio(
        [
            (1, 1, 1, [-50, -60, -70]),  # nearest, but alone on floor 1
            (0, 2, 2, [-50, -60, -72]),
            (0, 4, 4, [-50, -60, -68]),
            (0, 6, 6, [-50, -62, -70]),
        ],
        posK=1,
    )
    fix = model.estimate(scan(-50, -60, -70.9))
    assert fix is not None
    assert fix.floor == 0
    assert (fix.x, fix.y) == (2, 2)


def test_ties_keep_map_order_and_take_the_lower_floor():
    same = [-50, -60, -70]
    fix = radio([(1, 7, 7, same), (0, 3, 3, same)], posK=1).estimate(scan(*same))
    assert fix is not None
    assert (fix.floor, fix.x) == (0, 3)
    fix = radio([(0, 7, 7, same), (0, 3, 3, same)], posK=1).estimate(scan(*same))
    assert fix is not None
    assert fix.x == 7


def two_points():
    points = {"A": Point("A", 0, 0.0, 0.0), "B": Point("B", 0, 4.0, 0.0)}
    scans = [
        Scan("A", "p1", "t1", (("aa", -50), ("bb", -60), ("cc", -70))),
        Scan("A", "p1", "t2", (("aa", -52), ("bb", -60), ("cc", -70))),
        Scan("A", "p1", "t3", (("aa", -90), ("bb", -60), ("cc", -70), ("only-a", -50))),
        Scan("B", "p2", "t4", (("aa", -55), ("bb", -65), ("cc", -75))),
    ]
    return points, scans


def test_ap_universe_needs_the_share_and_the_strength():
    _, scans = two_points()
    assert ap_universe(scans, 0.5) == ["aa", "bb", "cc"]
    assert ap_universe(scans, 0.25) == ["aa", "bb", "cc", "only-a"]
    weak = [Scan("A", "p", "t", (("x", -91),))]
    assert ap_universe(weak, 0.1) == []


def test_map_has_one_median_row_per_point():
    points, scans = two_points()
    data = build_map(scans, points, ap_share=0.5)
    assert data["aps"] == ["aa", "bb", "cc"]
    assert [p["v"] for p in data["points"]] == [[-52, -60, -70], [-55, -65, -75]]
    assert all(isinstance(v, int) for p in data["points"] for v in p["v"])


def test_the_held_out_point_is_not_in_the_map():
    points, scans = two_points()
    outcomes = leave_one_point_out(scans, points, ap_share=0.1, pos_k=1)
    # each point can only be answered with the other one, 4 m away
    assert [o.error_m for o in outcomes] == [4.0, 4.0, 4.0, 4.0]
    report = summarise(outcomes)
    assert report["medianM"] == 4.0
    assert report["floorAcc"] == 1.0
    assert set(report["perDevice"]) == {"p1", "p2"}


def test_a_wrong_floor_counts_against_floor_accuracy_not_metres():
    points, scans = two_points()
    points["B"] = Point("B", 1, 4.0, 0.0)
    report = summarise(leave_one_point_out(scans, points, ap_share=0.1))
    assert report["floorAcc"] == 0.0
    assert report["medianM"] is None


def row(label="A", floor=0, bssid="AA", ts="t1", device="p"):
    return SurveyRow(label, floor, None, None, ts, device, bssid, "", -50, 2412)


def test_group_scans_refuses_unknown_labels_and_wrong_floors():
    points = {"A": Point("A", 0, 0, 0)}
    scans = group_scans([row(bssid="AA"), row(bssid="BB"), row(ts="t2")], points)
    assert [(s.ts, len(s.readings)) for s in scans] == [("t1", 2), ("t2", 1)]
    assert scans[0].readings[0][0] == "aa"
    with pytest.raises(ValueError, match="no coordinates"):
        group_scans([row(label="Z")], points)
    with pytest.raises(ValueError, match="floor"):
        group_scans([row(floor=1)], points)


def config(mode, median, floor_acc=1.0):
    return {"featureMode": mode, "medianM": median, "floorAcc": floor_acc}


def test_another_feature_mode_must_win_clearly():
    assert choose([config("rank", 2.9), config("raw", 3.0)])["featureMode"] == "raw"
    assert choose([config("rank", 2.0), config("raw", 3.0)])["featureMode"] == "rank"
    assert choose([config("rank", 2.0, 0.9), config("raw", 3.0)])["featureMode"] == "raw"


def test_tau_keeps_most_scans_above_the_threshold():
    points, scans = two_points()
    outcomes = leave_one_point_out(scans, points, ap_share=0.5, pos_k=1)
    tau = fit_tau(outcomes)
    far = max(o.fix.mean_distance for o in outcomes if o.fix)
    assert math.exp(-far / tau) == pytest.approx(0.3, abs=0.05)


def test_radio_map_checksum_and_parity_cases():
    points, scans = two_points()
    metrics = {"medianM": 1.0, "p90M": 2.0, "floorAcc": 1.0, "other": 5}
    finished = finish_map(build_map(scans, points, ap_share=0.5), "D", "D-1", metrics)
    assert finished["metrics"] == {"medianM": 1.0, "p90M": 2.0, "floorAcc": 1.0}
    assert finished["checksum"].startswith("sha256:")
    other = finish_map(build_map(scans, points, ap_share=0.5), "D", "D-2", metrics)
    assert other["checksum"] != finished["checksum"]
    cases = parity_cases(json.loads(json.dumps(finished)), scans, count=2)
    assert len(cases) == 2
    fix = RadioMap(finished).estimate(scans[0].readings)
    assert fix is not None
    assert cases[0]["expected"]["x"] == round(fix.x, 4)


def test_committed_survey_points_are_on_the_floor_plans():
    seed = json.loads((ROOT / "data" / "seed" / "d_block.json").read_text(encoding="utf-8"))
    size = {f["level"]: (f["width_m"], f["height_m"]) for f in seed["floors"]}
    text = (ROOT / "data" / "positioning" / "d_block_points.json").read_text(encoding="utf-8")
    points = load_points(json.loads(text))
    counts = {level: sum(p.floor == level for p in points.values()) for level in (-1, 0, 1)}
    assert counts == {-1: 20, 0: 21, 1: 26}
    for p in points.values():
        assert 0 < p.x < size[p.floor][0] and 0 < p.y < size[p.floor][1], p.label


def load_cli():
    spec = importlib.util.spec_from_file_location(
        "train_positioning", ROOT / "tools" / "train_positioning.py"
    )
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


HEADER = "point_label,floor,x,y,ts,device,bssid,ssid,rssi,freq"


def write_survey(tmp_path, extra=""):
    lines = [HEADER]
    for n, label in enumerate(("A", "B", "C")):
        for t in range(3):
            ts = f"2026-12-22T10:0{n}:0{t}Z"
            for i, bssid in enumerate(("AA", "BB", "CC")):
                lines.append(f"{label},0,,,{ts},p,{bssid},,{-50 - 10 * n - i - t},2412")
    lines.append("A,0,,,2026-12-11T10:00:00Z,p,AA,,-20,2412")  # an old test scan
    csv_file = tmp_path / "survey.csv"
    csv_file.write_text("\n".join(lines) + "\n" + extra, encoding="utf-8")
    points = {label: {"floor": 0, "x": 3 * n, "y": 0} for n, label in enumerate("ABC")}
    points_file = tmp_path / "points.json"
    points_file.write_text(json.dumps({"points": points}), encoding="utf-8")
    return [str(csv_file), "--points", str(points_file), "--out", str(tmp_path / "out")]


def test_one_command_builds_map_metrics_and_parity(tmp_path, capsys):
    args = write_survey(tmp_path)
    assert load_cli().main([*args, "--since", "2026-12-22"]) == 0
    assert "1 before --since" in capsys.readouterr().out
    out = tmp_path / "out"
    radio_map = json.loads((out / "radio_map.json").read_text(encoding="utf-8"))
    metrics = json.loads((out / "metrics.json").read_text(encoding="utf-8"))
    parity = json.loads((out / "parity.json").read_text(encoding="utf-8"))
    assert len(radio_map["points"]) == 3
    assert radio_map["version"] == "D-2026-12-22-1"
    assert metrics["scans"] == 9
    assert len(parity["cases"]) == 9
    first = (out / "radio_map.json").read_bytes()
    report = tmp_path / "eval.md"
    assert load_cli().main([*args, "--since", "2026-12-22", "--report", str(report)]) == 0
    text = report.read_text(encoding="utf-8")
    assert "9 real scans at 3 points on 1 floors" in text
    assert "floor yes" in text and "AA" not in text
    assert (out / "radio_map.json").read_bytes() == first  # reproducible


def test_cli_reports_bad_input_without_a_traceback(tmp_path, capsys):
    args = write_survey(tmp_path, "Z,0,,,2026-12-22T11:00:00Z,p,AA,,-50,2412\n")
    assert load_cli().main(args) == 1
    assert "ERROR: no coordinates for these labels: Z" in capsys.readouterr().out
    assert not (tmp_path / "out").exists()
