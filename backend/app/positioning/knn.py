"""Two-stage k-NN on a radio map (step C-10): the reference for the phone (C-12).

The TypeScript estimator must give the same answer, so every rule is written here
and nowhere else:

  1. Scan vector: one slot per AP of the map, in map order. BSSIDs are compared in
     lower case. Heard twice: the stronger value. Not heard, or weaker than
     CLIP_DBM: ``missingDbm``.
  2. Fewer than ``minKnownAps`` slots are heard: no answer.
  3. Distance to every map point (``metric``). Nearest first; equal distances keep
     the order of the points in the map.
  4. Floor: the ``floorK`` nearest points vote with weight 1 / (d + EPS). The largest
     total wins; equal totals: the lower floor.
  5. Position: weighted mean (same weights) of the ``posK`` nearest points on that floor.
  6. confidence = exp(-mean distance of those / tauDb) * min(1, known / 6)
  7. errorM = weighted RMS distance of those points from the answer, at least MIN_ERROR_M.

featureMode "rank" replaces the vector of step 1 by ranks: the weakest heard AP
gets 1, the next 2, ... (equal values share the lower rank); not heard stays 0.
"""

import math
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from typing import Any

import numpy as np
import numpy.typing as npt

CLIP_DBM = -90
MISSING_DBM = -100
EPS = 1e-6
MIN_ERROR_M = 1.5
FULL_CONFIDENCE_APS = 6
MIN_CONFIDENCE = 0.25  # below this the app asks for a QR code or a manual position
METRICS = ("euclidean", "manhattan", "cosine")
FEATURE_MODES = ("raw", "rank")

Vector = npt.NDArray[np.float64]


@dataclass(frozen=True)
class Fix:
    floor: int
    x: float
    y: float
    confidence: float
    error_m: float
    known_aps: int
    mean_distance: float

    @property
    def fallback_required(self) -> bool:
        return self.confidence < MIN_CONFIDENCE


def scan_vector(
    scan: Iterable[tuple[str, float]], aps: Mapping[str, int], missing: float = MISSING_DBM
) -> Vector:
    """``scan`` is (bssid, rssi) pairs; ``aps`` maps a lower-case BSSID to its slot."""
    vector = np.full(len(aps), float(missing))
    for bssid, rssi in scan:
        slot = aps.get(bssid.lower())
        if slot is not None and rssi >= CLIP_DBM and rssi > vector[slot]:
            vector[slot] = rssi
    return vector


def to_features(vectors: Vector, mode: str, missing: float = MISSING_DBM) -> Vector:
    """Apply ``featureMode`` to one vector or to a matrix of row vectors."""
    if mode == "raw":
        return vectors
    if mode != "rank":
        raise ValueError(f"unknown featureMode {mode!r}")
    rows = np.atleast_2d(vectors)
    out = np.zeros_like(rows)
    for i, row in enumerate(rows):
        heard = row > missing
        out[i, heard] = np.searchsorted(np.sort(row[heard]), row[heard], side="left") + 1
    return out.reshape(vectors.shape)


def distances(query: Vector, points: Vector, metric: str) -> Vector:
    """Distance from one feature vector to every row of ``points``."""
    if metric == "euclidean":
        return np.asarray(np.sqrt(((points - query) ** 2).sum(axis=1)))
    if metric == "manhattan":
        return np.asarray(np.abs(points - query).sum(axis=1))
    if metric == "cosine":
        # on "signal above missing", so that not-heard APs do not dominate the angle
        base = MISSING_DBM if query.min() < 0 else 0
        a, b = query - base, points - base
        norm = np.linalg.norm(a) * np.linalg.norm(b, axis=1)
        return np.asarray(1.0 - (b @ a) / np.where(norm == 0, 1.0, norm))
    raise ValueError(f"unknown metric {metric!r}")


class RadioMap:
    """The radio map in the client format (LLD 3.4.1), ready to be asked."""

    def __init__(self, data: Mapping[str, Any]) -> None:
        self.metric: str = data["metric"]
        self.mode: str = data["featureMode"]
        self.missing: float = data["missingDbm"]
        self.floor_k: int = data["floorK"]
        self.pos_k: int = data["posK"]
        self.tau: float = data["tauDb"]
        self.min_known: int = data["minKnownAps"]
        self.aps = {bssid.lower(): i for i, bssid in enumerate(data["aps"])}
        self.floors = [int(p["f"]) for p in data["points"]]
        self.xy = np.array([[p["x"], p["y"]] for p in data["points"]], dtype=float)
        raw = np.array([p["v"] for p in data["points"]], dtype=float)
        self.features = to_features(raw, self.mode, self.missing)

    def estimate(self, scan: Iterable[tuple[str, float]]) -> Fix | None:
        vector = scan_vector(scan, self.aps, self.missing)
        known = int((vector > self.missing).sum())
        if known < self.min_known:
            return None
        d = distances(to_features(vector, self.mode, self.missing), self.features, self.metric)
        order = [int(i) for i in np.argsort(d, kind="stable")]
        votes: dict[int, float] = {}
        for i in order[: self.floor_k]:
            votes[self.floors[i]] = votes.get(self.floors[i], 0.0) + 1.0 / (float(d[i]) + EPS)
        floor = min(votes, key=lambda f: (-votes[f], f))
        near = [i for i in order if self.floors[i] == floor][: self.pos_k]
        weights = np.array([1.0 / (float(d[i]) + EPS) for i in near])
        weights /= weights.sum()
        x, y = (float(v) for v in weights @ self.xy[near])
        spread = float(np.sqrt(weights @ ((self.xy[near] - (x, y)) ** 2).sum(axis=1)))
        mean_distance = float(np.mean(d[near]))
        confidence = math.exp(-mean_distance / self.tau) * min(1.0, known / FULL_CONFIDENCE_APS)
        return Fix(floor, x, y, confidence, max(spread, MIN_ERROR_M), known, mean_distance)
