"""Reference implementation of the TEDU Guide WiFi position (D block, floors -1, 0, 1).

fingerprint per point -> Gaussian-process map on 1 m cells -> floor (all devices)
-> place on that floor (only the devices heard there). Needs numpy only.
The walking part (steps + compass + particle filter) is class Tracker in android/template.html.
"""
import csv, re
from collections import Counter, defaultdict
from pathlib import Path
import numpy as np

MISSING, FLOOR_DBM = -100.0, -90          # not heard / weaker than this counts as not heard
LENGTH, SIGMA_F, SIGMA_N, SIGMA_SCAN, TEMP = 20.0, 10.0, 4.0, 6.0, 12.0
FILES = ("survey_d-1_23aralik.csv", "survey_d0_22aralik.csv", "survey_d1_23aralik.csv")


def _grid(xs, ys):
    return [(x, y) for x in xs for y in ys]


_a = np.arange
#: Walkable 1 m cells of the surveyed corridors and halls, in floor metres (x right, y up).
CELLS = {
    0: np.array(_grid(_a(8.5, 36.1), (19.0, 20.0)) + _grid(_a(33.5, 37), _a(14, 19)) + _grid(_a(38, 58), _a(7, 17))
                + _grid(_a(58, 92), (7.5, 8.5, 9.5)) + [(37, 15), (37.5, 16)]),
    -1: np.array(_grid((31.5, 32.5), _a(14.5, 24.0)) + _grid(_a(33.5, 55.6), _a(14, 18)) + _grid(_a(51.5, 55.6), _a(5.5, 14))
                 + _grid(_a(51.5, 55.6), (18.0, 19.0)) + _grid(_a(56.5, 95.0), _a(6, 11))),
    1: np.array(_grid(_a(8.5, 37.6), (19.0, 20.0)) + _grid(_a(33.5, 37.6), _a(14, 19)) + _grid(_a(38.5, 57.6), _a(6, 14))
                + _grid(_a(38.5, 45), _a(14, 18)) + _grid(_a(54.5, 57.6), _a(14, 18)) + _grid(_a(58.5, 92), _a(6, 11))),
}


class Survey:
    """All scans as one matrix. point = 'floor:label', for example '0:C11-12'."""

    def __init__(self, folder):
        scans, self.xy = defaultdict(dict), {}
        for name in FILES:
            with open(Path(folder) / name, encoding="utf-8-sig", newline="") as f:
                for r in csv.DictReader(f):
                    label = re.search(r"C\d.*$", r["point_label"])[0]
                    point = f"{int(r['floor'])}:{label}"
                    scans[(r["ts"], int(r["floor"]), point, r["device"])][r["bssid"]] = int(r["rssi"])
                    self.xy[point] = np.array([float(r["x"]), float(r["y"])])
        self.keys = sorted(scans)
        self.scans = scans
        count = Counter(b for k in self.keys for b in scans[k])
        self.aps = [b for b in count if count[b] >= 5]
        index = {b: i for i, b in enumerate(self.aps)}
        self.m = np.full((len(self.keys), len(self.aps)), MISSING)
        for i, k in enumerate(self.keys):
            for b, v in scans[k].items():
                if b in index and v >= FLOOR_DBM:
                    self.m[i, index[b]] = v
        self.floor = np.array([k[1] for k in self.keys])
        self.point = np.array([k[2] for k in self.keys])
        self.device = np.array([k[3] for k in self.keys])

    def fingerprint(self, rows, point):
        """Median of each phone's scans, then the mean of the phones."""
        r = rows & (self.point == point)
        return np.mean([np.median(self.m[r & (self.device == d)], 0) for d in sorted(set(self.device[r]))], 0)


class RadioMap:
    def __init__(self, survey, rows, floors):
        self.use = (survey.m[rows] > MISSING).mean(0) >= 0.01
        self.parts = {}
        kernel = lambda a, b: SIGMA_F**2 * np.exp(-np.hypot(*(a[:, None] - b[None]).transpose(2, 0, 1)) / LENGTH)
        for f in floors:
            points = sorted(set(survey.point[rows & (survey.floor == f)]))
            at = np.array([survey.xy[p] for p in points])
            seen = np.array([survey.fingerprint(rows, p) for p in points])[:, self.use]
            w = kernel(CELLS[f], at) @ np.linalg.inv(kernel(at, at) + SIGMA_N**2 * np.eye(len(at)))
            mean = seen.mean(0)
            var = SIGMA_F**2 - (w * kernel(CELLS[f], at)).sum(1) + SIGMA_SCAN**2
            self.parts[f] = (mean + w @ (seen - mean), var)

    def locate(self, scan):
        """-> floor, (x, y), probability of that floor"""
        q = scan[self.use]
        ll = {f: (-0.5 * ((e - q) ** 2).sum(1) / v - 0.5 * len(q) * np.log(v)) / TEMP for f, (e, v) in self.parts.items()}
        top = max(v.max() for v in ll.values())
        p = {f: np.exp(v - top) for f, v in ll.items()}
        best = max(p, key=lambda f: p[f].sum())
        return best, p[best] @ CELLS[best] / p[best].sum(), p[best].sum() / sum(v.sum() for v in p.values())


def knn(survey, rows, scan, k=3):
    """The planned baseline: 3 nearest fingerprints, weight 1/distance."""
    use = (survey.m[rows] > MISSING).mean(0) >= 0.01
    points = sorted(set(survey.point[rows]))
    seen = np.array([survey.fingerprint(rows, p) for p in points])[:, use]
    floors = np.array([int(p.split(":")[0]) for p in points])
    d = np.sqrt(((seen[None] - scan[:, None][:, :, use]) ** 2).mean(2)) if scan.ndim == 2 else None
    out = []
    for row in d:
        order = np.argsort(row)
        f = Counter(floors[order[:k]]).most_common(1)[0][0]
        near = [j for j in order if floors[j] == f][:k]
        w = 1 / (row[near] + 1e-3)
        out.append((f, (w[:, None] * np.array([survey.xy[points[j]] for j in near])).sum(0) / w.sum()))
    return out
