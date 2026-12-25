"""UT-POS-002: the GP map method (C-10) on small made-up data."""

import pytest

from app.positioning.gp import GpMap, build_gp_map, gp_leave_one_point_out, load_cells
from app.positioning.train import Point, Scan

APS = [f"aa:{i:02d}" for i in range(6)]
CELLS = {0: [(float(x), 0.0) for x in range(21)], 1: [(float(x), 0.0) for x in range(21)]}
POINTS = {
    f"F{f}-{x}": Point(f"F{f}-{x}", f, float(x), 0.0) for f in (0, 1) for x in (0, 5, 10, 15, 20)
}


def heard(floor: int, x: float) -> tuple[tuple[str, int], ...]:
    """Three APs per floor, at x = 0, 10 and 20; 2 dB weaker per metre."""
    return tuple((APS[floor * 3 + i], int(-40 - 2 * abs(x - 10 * i))) for i in range(3))


def survey() -> list[Scan]:
    return [Scan(p.label, "phone", "t", heard(p.floor, p.x)) for p in POINTS.values()]


@pytest.fixture(scope="module")
def model() -> GpMap:
    return GpMap(build_gp_map(survey(), POINTS, CELLS))


@pytest.mark.parametrize(("floor", "x"), [(0, 5.0), (0, 12.0), (1, 15.0)])
def test_finds_floor_and_place_also_between_points(model, floor, x):
    fix = model.estimate(heard(floor, x))
    assert fix is not None
    assert fix.floor == floor
    # three APs and a high temperature: the answer is careful, pulled towards the middle
    assert fix.x == pytest.approx(x, abs=4.0)
    assert fix.y == 0.0  # only walkable cells can be answered
    assert not fix.fallback_required


def test_walking_along_the_corridor_moves_the_answer_the_same_way(model):
    xs = [model.estimate(heard(0, x)).x for x in (0.0, 5.0, 10.0, 15.0, 20.0)]
    assert xs == sorted(xs)
    assert xs[-1] - xs[0] > 6  # 20 m walked; the edges are pulled in


def test_too_few_known_aps_gives_no_answer(model):
    assert model.estimate([(APS[0], -40), (APS[1], -50)]) is None
    assert model.estimate([("ff:ff", -40)] * 5) is None
    assert model.estimate([(a, -95) for a in APS]) is None  # weaker than the clip level


def test_bssid_case_does_not_matter(model):
    upper = [(b.upper(), r) for b, r in heard(0, 5.0)]
    assert model.estimate(upper) == model.estimate(heard(0, 5.0))


def test_fingerprint_is_the_median_per_phone_then_the_mean_of_phones():
    one = {"P": Point("P", 0, 0.0, 0.0)}
    values = {("a", "1"): -40, ("a", "2"): -42, ("a", "3"): -80, ("b", "1"): -60}
    scans = [Scan("P", phone, t, ((APS[0], v),)) for (phone, t), v in values.items()]
    radio = build_gp_map(scans, one, CELLS)
    assert radio["floors"][0]["points"][0]["v"] == [-51.0]  # (median -42 and -60) / 2


def test_left_out_point_is_not_in_the_map_it_is_tested_on():
    extra = [*survey(), Scan("F0-5", "phone", "u", (("zz:00", -40),) * 1)]
    assert "zz:00" in build_gp_map(extra, POINTS, CELLS)["aps"]
    outcomes = gp_leave_one_point_out(extra, POINTS, CELLS)
    lonely = next(o for o in outcomes if o.scan.readings == (("zz:00", -40),))
    assert lonely.fix is None  # its only AP was known from this point alone


def test_a_floor_without_walkable_cells_is_refused():
    with pytest.raises(ValueError, match="no walkable cells"):
        build_gp_map(survey(), POINTS, {0: CELLS[0]})


def test_committed_cells_cover_the_three_surveyed_floors():
    import json
    from pathlib import Path

    path = Path(__file__).resolve().parents[2] / "data/positioning/d_block_cells.json"
    cells = load_cells(json.loads(path.read_text(encoding="utf-8")))
    assert {f: len(c) for f, c in cells.items()} == {-1: 362, 0: 380, 1: 459}
