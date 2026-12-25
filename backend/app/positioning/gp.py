"""Gaussian-process map position (C-10): the method the app uses; k-NN (knn.py) is the baseline.

The TypeScript estimator (C-12) must give the same answer, so the rules are written here:

  1. A point's fingerprint: per phone the median of its scans, then the mean of the phones.
     Not heard, or weaker than CLIP_DBM: ``missingDbm``.
  2. For every floor and every AP, a Gaussian process over the floor's points predicts the
     signal on each walkable 1 m cell. Kernel: sigmaF^2 * exp(-distance / lengthM), noise
     sigmaN on the diagonal; the prior mean is the AP's mean over the floor's points.
     Each cell also gets a variance: sigmaF^2 - (what the points explain) + sigmaScan^2.
  3. The scan's log-likelihood on a cell is
     (-0.5 * sum((predicted - heard)^2) / variance - 0.5 * APs * log(variance)) / temperature.
  4. Floor: with the APs of ``floorAps``, the floor whose cells hold the most probability
     (equal totals: the lower floor).
  5. Position: with that floor's own APs, the probability-weighted mean of its cells.
  6. confidence = probability of the floor * min(1, known / 6)
  7. errorM = weighted RMS distance of the cells from the answer, at least MIN_ERROR_M.
  Fewer than ``minKnownAps`` of the ``floorAps`` heard: no answer.

The radio map holds only the fingerprints and the cells; step 2 is computed when it is
loaded, so the download stays small.
"""

import math
from collections import defaultdict
from collections.abc import Iterable, Mapping, Sequence
from typing import Any

import numpy as np

from app.positioning.knn import (
    FULL_CONFIDENCE_APS,
    MIN_ERROR_M,
    MISSING_DBM,
    Fix,
    Vector,
    scan_vector,
)
from app.positioning.train import MIN_KNOWN_APS, Outcome, Point, Scan

LENGTH_M, SIGMA_F, SIGMA_N, SIGMA_SCAN, TEMPERATURE = 20.0, 10.0, 4.0, 6.0, 12.0
AP_SHARE = 0.01  # an AP counts when at least this share of the scans hears it

Cells = Mapping[int, Sequence[tuple[float, float]]]


def load_cells(data: Mapping[str, Any]) -> dict[int, list[tuple[float, float]]]:
    """``{"cells": {"0": [[x, y], ...]}}``: where one can walk, per floor, in plan metres."""
    return {int(f): [(float(x), float(y)) for x, y in c] for f, c in data["cells"].items()}


def build_gp_map(
    scans: Sequence[Scan], points: Mapping[str, Point], cells: Cells
) -> dict[str, Any]:
    """The radio map of the GP method."""
    floors = sorted({points[s.label].floor for s in scans})
    missing_cells = [f for f in floors if not cells.get(f)]
    if missing_cells:
        raise ValueError(f"no walkable cells for floor {missing_cells}")

    everything = sorted({b for s in scans for b, _ in s.readings})
    slot = {b: i for i, b in enumerate(everything)}
    matrix = np.stack([scan_vector(s.readings, slot) for s in scans])
    floor_of = np.array([points[s.label].floor for s in scans])

    def used(rows: Any) -> set[int]:
        share = (matrix[rows] > MISSING_DBM).mean(axis=0)
        return set(np.flatnonzero(share >= AP_SHARE).tolist())

    floor_stage = used(np.arange(len(scans)))
    per_floor = {f: used(floor_of == f) for f in floors}
    keep = sorted(floor_stage.union(*per_floor.values()))
    position = {original: i for i, original in enumerate(keep)}

    by_point: dict[str, dict[str, list[Vector]]] = defaultdict(lambda: defaultdict(list))
    for scan, vector in zip(scans, matrix, strict=True):
        by_point[scan.label][scan.device].append(vector[keep])

    out_floors = []
    for f in floors:
        rows = []
        for label in sorted(name for name in by_point if points[name].floor == f):
            phones = by_point[label]
            v = np.mean([np.median(phones[d], axis=0) for d in sorted(phones)], axis=0)
            p = points[label]
            rows.append(
                {
                    "x": round(p.x, 2),
                    "y": round(p.y, 2),
                    "v": [round(float(a), 3) for a in v],
                }
            )
        out_floors.append(
            {
                "f": f,
                "aps": [position[i] for i in sorted(per_floor[f])],
                "cells": [[x, y] for x, y in cells[f]],
                "points": rows,
            }
        )
    return {
        "method": "gp",
        "missingDbm": MISSING_DBM,
        "minKnownAps": MIN_KNOWN_APS,
        "lengthM": LENGTH_M,
        "sigmaF": SIGMA_F,
        "sigmaN": SIGMA_N,
        "sigmaScan": SIGMA_SCAN,
        "temperature": TEMPERATURE,
        "aps": [everything[i] for i in keep],
        "floorAps": [position[i] for i in sorted(floor_stage)],
        "floors": out_floors,
    }


class GpMap:
    """A loaded GP radio map, ready to be asked."""

    def __init__(self, data: Mapping[str, Any]) -> None:
        self.missing: float = data["missingDbm"]
        self.min_known: int = data["minKnownAps"]
        self.temperature: float = data["temperature"]
        self.aps = {bssid.lower(): i for i, bssid in enumerate(data["aps"])}
        self.floor_aps = np.array(data["floorAps"], dtype=int)
        length, sigma_f = data["lengthM"], data["sigmaF"]

        def kernel(a: Vector, b: Vector) -> Vector:
            d = np.hypot(*(a[:, None] - b[None]).transpose(2, 0, 1))
            return np.asarray(sigma_f**2 * np.exp(-d / length))

        # floor -> (cells, predicted signal per cell and AP, variance per cell, its APs)
        self.floors: dict[int, tuple[Vector, Vector, Vector, Any]] = {}
        for floor in data["floors"]:
            cells = np.array(floor["cells"], dtype=float)
            at = np.array([[p["x"], p["y"]] for p in floor["points"]], dtype=float)
            seen = np.array([p["v"] for p in floor["points"]], dtype=float)
            k = kernel(cells, at)
            noisy = kernel(at, at) + data["sigmaN"] ** 2 * np.eye(len(at))
            w = np.linalg.solve(noisy, k.T).T
            mean = seen.mean(axis=0)
            variance = sigma_f**2 - (w * k).sum(axis=1) + data["sigmaScan"] ** 2
            self.floors[int(floor["f"])] = (
                cells,
                np.asarray(mean + w @ (seen - mean)),
                np.asarray(variance),
                np.array(floor["aps"], dtype=int),
            )

    def _log_likelihood(self, floor: int, query: Vector, use: Any) -> Vector:
        _, predicted, variance, _ = self.floors[floor]
        square = ((predicted[:, use] - query[use]) ** 2).sum(axis=1)
        ll = (-0.5 * square / variance - 0.5 * len(use) * np.log(variance)) / self.temperature
        return np.asarray(ll)

    def estimate(self, scan: Iterable[tuple[str, float]]) -> Fix | None:
        query = scan_vector(scan, self.aps, self.missing)
        known = int((query[self.floor_aps] > self.missing).sum())
        if known < self.min_known:
            return None

        ll = {f: self._log_likelihood(f, query, self.floor_aps) for f in self.floors}
        top = max(float(v.max()) for v in ll.values())
        mass = {f: float(np.exp(v - top).sum()) for f, v in ll.items()}
        floor = min(mass, key=lambda f: (-mass[f], f))
        probability = mass[floor] / sum(mass.values())

        cells, _, _, own = self.floors[floor]
        here = self._log_likelihood(floor, query, own)
        weights = np.exp(here - here.max())
        weights /= weights.sum()
        x, y = (float(v) for v in weights @ cells)
        spread = math.sqrt(float(weights @ ((cells - (x, y)) ** 2).sum(axis=1)))
        confidence = probability * min(1.0, known / FULL_CONFIDENCE_APS)
        return Fix(floor, x, y, confidence, max(spread, MIN_ERROR_M), known, 0.0)


def gp_leave_one_point_out(
    scans: Sequence[Scan], points: Mapping[str, Point], cells: Cells
) -> list[Outcome]:
    """Like train.leave_one_point_out: the point is in neither the map nor the AP list."""
    out = []
    for label in sorted({s.label for s in scans}):
        model = GpMap(build_gp_map([s for s in scans if s.label != label], points, cells))
        truth = points[label]
        for scan in (s for s in scans if s.label == label):
            fix = model.estimate(scan.readings)
            error = None
            if fix is not None and fix.floor == truth.floor:
                error = math.hypot(fix.x - truth.x, fix.y - truth.y)
            out.append(Outcome(scan, fix, truth.floor, error))
    return out
