"""Convert metres between two calibrations of the same floor plans.

tools/refine_graph.py (and tools/draft_graph.py) have corridor lines that were read off the
pictures in metres of an OLD calibration (calibration.legacy-0.065.json, the estimate used before
the S-04 campus measurement). Instead of re-typing those numbers, refine_graph works in that old
frame and this module converts:

    current metres  --to_legacy-->  old metres   (rooms, floor bounds read from campus.D.json)
    old metres      --to_current--> current metres (the graph that is written)

Both are exact per-floor maps through the PDF page points, built the same way as
tools/build_web_data.py builds metres:  ref = s*page + t,  x = (rx - X0)*k,  y = (Y0 - ry)*k.
"""
from __future__ import annotations

import copy
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class Frame:
    def __init__(self, cal: dict, plans: Path):
        self.k = cal["metersPerPt"]
        self.t = {int(f): v for f, v in cal["floors"].items()}
        corners = []
        for meta in plans.glob("*.meta.json"):
            lv = int(meta.name.split(".")[0])
            c = json.loads(meta.read_text(encoding="utf-8"))["crop_pt"]
            corners += [self._ref(lv, c["x0"], c["y0"]), self._ref(lv, c["x1"], c["y1"])]
        self.X0 = min(x for x, _ in corners)
        self.Y0 = max(y for _, y in corners)

    def _ref(self, lv, px, py):
        t = self.t[lv]
        return t["s"] * px + t["tx"], t["s"] * py + t["ty"]

    def to_page(self, lv, x, y):
        t = self.t[lv]
        rx, ry = x / self.k + self.X0, self.Y0 - y / self.k
        return (rx - t["tx"]) / t["s"], (ry - t["ty"]) / t["s"]

    def to_m(self, lv, px, py):
        rx, ry = self._ref(lv, px, py)
        return (rx - self.X0) * self.k, (self.Y0 - ry) * self.k


class Convert:
    def __init__(self, block: str = "D"):
        plans = ROOT / "data" / "floorplans" / block
        self.old = Frame(json.loads((plans / "calibration.legacy-0.065.json").read_text(encoding="utf-8")), plans)
        self.new = Frame(json.loads((plans / "calibration.json").read_text(encoding="utf-8")), plans)

    def to_legacy(self, lv, x, y):
        return self.old.to_m(lv, *self.new.to_page(lv, x, y))

    def to_current(self, lv, x, y):
        return self.new.to_m(lv, *self.old.to_page(lv, x, y))

    def campus_to_legacy(self, campus: dict) -> dict:
        c = copy.deepcopy(campus)
        for fl in c["floors"]:
            (yb, xa), (yt, xb) = fl["bounds"]
            xa2, yb2 = self.to_legacy(fl["floor"], xa, yb)
            xb2, yt2 = self.to_legacy(fl["floor"], xb, yt)
            fl["bounds"] = [[round(yb2, 2), round(xa2, 2)], [round(yt2, 2), round(xb2, 2)]]
        for loc in c["locations"]:
            lv = loc["floor"]
            loc["x"], loc["y"] = (round(v, 2) for v in self.to_legacy(lv, loc["x"], loc["y"]))
            loc["anchors"] = [[round(v, 2) for v in self.to_legacy(lv, *a)] for a in loc["anchors"]]
        return c
