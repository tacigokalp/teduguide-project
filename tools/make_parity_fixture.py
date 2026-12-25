"""PAR-POS-001 (C-12): the shared test data for the Python and TypeScript estimators.

    python tools/make_parity_fixture.py

Writes synthetic radio maps and scans with the answers of the Python estimator
(app/positioning/knn.py, the reference). The TypeScript estimator must give the
same answers (frontend, Vitest); backend/tests/test_parity_fixture.py fails when
the committed file no longer matches the Python rules.

Everything is made up: the repository is public, real BSSIDs stay out of it.
"""

import json
import math
import random
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app.positioning.knn import FEATURE_MODES, METRICS, RadioMap

FIXTURE = ROOT / "frontend/src/services/positioning/__fixtures__/knn-parity.json"
MAIN_CASES = 200  # LLD 3.4: the same 200 scans through both versions
OTHER_CASES = 30  # for every other metric / featureMode, so no branch is untested


def _bssid(i: int) -> str:
    return f"02:ab:cd:00:00:{i:02x}"  # locally administered: no real device


def _signal(rng: random.Random, ap: tuple[int, float, float], f: int, x: float, y: float) -> int:
    metres = math.dist((ap[1], ap[2]), (x, y))
    loss = 25 * math.log10(1 + metres) + 15 * abs(ap[0] - f)
    return round(-35 - loss + rng.gauss(0, 3))


def _world(rng: random.Random) -> tuple[list[tuple[int, float, float]], list[dict[str, Any]]]:
    aps = [(i % 3 - 1, rng.uniform(0, 60), rng.uniform(0, 25)) for i in range(24)]
    points = []
    for f in (-1, 0, 1):
        for i in range(8):
            x, y = 4.0 + 7.5 * i, 8.0 + 9.0 * (i % 2)
            v = [_signal(rng, ap, f, x, y) for ap in aps]
            points.append({"f": f, "x": x, "y": y, "v": [s if s >= -90 else -100 for s in v]})
    # Twins: same signals, other place. Equal distances must be settled the same way.
    points.append({**points[10], "x": 55.0, "y": 3.0})  # same floor: map order decides
    points.append({**points[17], "f": 0, "x": 2.0, "y": 22.0})  # two floors vote equally
    return aps, points


def _scan(
    rng: random.Random, aps: list[tuple[int, float, float]], point: dict[str, Any]
) -> list[tuple[str, int]]:
    x, y = point["x"] + rng.uniform(-3, 3), point["y"] + rng.uniform(-3, 3)
    heard = [(_bssid(i), _signal(rng, ap, point["f"], x, y)) for i, ap in enumerate(aps)]
    heard = [(b, s) for b, s in heard if rng.random() > 0.1]
    heard.append((_bssid(200), -40))  # an AP the map does not know
    if rng.random() < 0.3:  # heard twice, the second time in capitals and stronger
        heard.append((heard[0][0].upper(), heard[0][1] + 4))
    return heard


def _special(points: list[dict[str, Any]]) -> list[list[tuple[str, int]]]:
    def exact(i: int) -> list[tuple[str, int]]:
        return [(_bssid(k), s) for k, s in enumerate(points[i]["v"]) if s > -100]

    return [
        exact(10),  # distance 0 to a point and to its twin
        exact(17),  # distance 0 on two floors
        exact(3),
        exact(3) + [(_bssid(k), -89) for k in range(24)],  # heard twice: the weaker is ignored
        [],  # nothing heard
        [(_bssid(0), -50), (_bssid(1), -60)],  # fewer than minKnownAps
        [(_bssid(0), -50), (_bssid(1), -60), (_bssid(2), -70)],  # exactly minKnownAps
        [(_bssid(k), -95) for k in range(10)],  # all weaker than the clip level
        [(_bssid(0).upper(), -90), (_bssid(1), -90), (_bssid(2), -91), (_bssid(3), -90)],
        [(_bssid(200), -30), (_bssid(201), -30), (_bssid(202), -30)],  # only strangers
    ]


def build() -> dict[str, Any]:
    rng = random.Random(491)
    aps, points = _world(rng)
    taus = {"euclidean": 40.0, "manhattan": 150.0, "cosine": 0.3}
    maps: dict[str, dict[str, Any]] = {}
    cases: list[dict[str, Any]] = []
    main = ("raw", "cosine")  # what C-10 chose on the real data
    combos = [main] + [(m, d) for m in FEATURE_MODES for d in METRICS if (m, d) != main]
    for mode, metric in combos:
        name = f"{mode}-{metric}"
        maps[name] = {
            "featureMode": mode,
            "metric": metric,
            "missingDbm": -100,
            "floorK": 5,
            "posK": 3,
            "tauDb": taus[metric],
            "minKnownAps": 3,
            "aps": [_bssid(i) for i in range(len(aps))],
            "points": points,
        }
        model = RadioMap(maps[name])
        count = MAIN_CASES if (mode, metric) == main else OTHER_CASES
        special = _special(points)
        scans = special + [_scan(rng, aps, rng.choice(points)) for _ in range(count - len(special))]
        for scan in scans:
            fix = model.estimate(scan)
            expected = None
            if fix is not None:
                expected = {
                    "floor": fix.floor,
                    "x": round(fix.x, 6),
                    "y": round(fix.y, 6),
                    "confidence": round(fix.confidence, 6),
                    "errorM": round(fix.error_m, 6),
                    "knownAps": fix.known_aps,
                    "fallbackRequired": fix.fallback_required,
                }
            cases.append({"map": name, "scan": scan, "expected": expected})
    return {"maps": maps, "cases": cases}


def main() -> None:
    FIXTURE.parent.mkdir(parents=True, exist_ok=True)
    data = build()
    text = json.dumps(data, separators=(",", ":"))
    FIXTURE.write_text(text + "\n", encoding="utf-8", newline="\n")
    print(f"{FIXTURE.relative_to(ROOT)}: {len(data['cases'])} cases")


if __name__ == "__main__":
    main()
