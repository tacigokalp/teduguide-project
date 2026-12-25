"""PAR-POS-001 (C-12), Python half: the shared parity data still matches the reference.

The TypeScript half (frontend, LocalKnnEstimator.test.ts) checks the phone's
estimator against the same file. A rule changed in one place fails one of the two.
"""

import importlib.util
import json
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("parity", ROOT / "tools/make_parity_fixture.py")
assert spec and spec.loader
parity = importlib.util.module_from_spec(spec)
spec.loader.exec_module(parity)


def test_committed_parity_data_matches_the_python_estimator() -> None:
    committed = json.loads(parity.FIXTURE.read_text(encoding="utf-8"))
    fresh = json.loads(json.dumps(parity.build()))  # tuples -> lists, as in the file
    hint = "run: python tools/make_parity_fixture.py"

    assert committed["maps"] == fresh["maps"], hint
    assert len(committed["cases"]) == len(fresh["cases"]), hint
    for old, new in zip(committed["cases"], fresh["cases"], strict=True):
        assert (old["map"], old["scan"]) == (new["map"], new["scan"]), hint
        expected = new["expected"]
        assert old["expected"] == (expected and pytest.approx(expected, abs=1e-5)), hint


def test_parity_data_covers_what_it_should() -> None:
    cases = json.loads(parity.FIXTURE.read_text(encoding="utf-8"))["cases"]
    answered = [c["expected"] for c in cases if c["expected"]]

    assert sum(c["map"] == "raw-cosine" for c in cases) == 200
    assert len({c["map"] for c in cases}) == 6  # every metric with both feature modes
    assert {a["floor"] for a in answered} == {-1, 0, 1}
    assert {a["fallbackRequired"] for a in answered} == {True, False}
    assert any(c["expected"] is None for c in cases)


def test_committed_gp_parity_data_matches_the_python_estimator() -> None:
    committed = json.loads(parity.GP_FIXTURE.read_text(encoding="utf-8"))
    fresh = json.loads(json.dumps(parity.build_gp()))
    hint = "run: python tools/make_parity_fixture.py"

    assert committed["map"] == fresh["map"], hint
    assert len(committed["cases"]) == len(fresh["cases"]) == 200, hint
    for old, new in zip(committed["cases"], fresh["cases"], strict=True):
        assert old["scan"] == new["scan"], hint
        expected = new["expected"]
        assert old["expected"] == (expected and pytest.approx(expected, abs=1e-5)), hint
    answered = [c["expected"] for c in committed["cases"] if c["expected"]]
    assert {a["floor"] for a in answered} == {-1, 0, 1}
    assert len(answered) < 200  # some scans must get no answer
