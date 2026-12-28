"""Refine the D-block walking graph from the floor pictures (Backlog B-11).

What it does (repeatable, no hand edits needed):
  1. Reads the raster floor plans data/floorplans/D/<level>.png and the room list
     frontend/src/data/campus.D.json (room marker positions in metres, floor bounds).
  2. Finds door openings: the thin door-swing arcs are found with image processing
     (thin light-blue line pieces of door size), and the side of the arc that lies on a
     wall is the opening.  Each opening is given to the room on one side of it by
     labelling the free space between the thick (dark blue) walls.
  3. Builds every floor (-2 .. 4) from corridor centre lines (CORRIDORS below, read off the
     pictures in metres) + one door node per room at its real opening + stairs/lift nodes.
     Each door is joined to the nearest corridor point that it can reach without crossing a
     wall (checked on the picture).
  4. Links the floors through the same stair/lift shafts (same refCode shaft name).
  5. Writes data/nav/D.json and frontend/src/data/nav.D.json (still "draft": true) with a
     "needsCampusCheck" list, and _checks/D/<level>.png (graph drawn over each plan).

Does NOT replace tools/draft_graph.py and does not read its output: it rebuilds the graph.

Usage:  python tools/refine_graph.py [--no-images]
Needs:  pillow, numpy, scipy
"""
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi

from frame import Convert  # same folder

ROOT = Path(__file__).resolve().parents[1]
BLOCK = "D"
PLANS = ROOT / "data" / "floorplans" / BLOCK
CAMPUS = ROOT / "frontend" / "src" / "data" / f"campus.{BLOCK}.json"
OUTS = [ROOT / "data" / "nav" / f"{BLOCK}.json", ROOT / "frontend" / "src" / "data" / f"nav.{BLOCK}.json"]
CHECKS = ROOT / "_checks" / BLOCK

# ---------------------------------------------------------------------------------------------
# Hand-read layout per floor, in metres of that floor's frame (x right, y up).
# CORRIDORS: centre lines of walkable corridors/halls as polylines.
# SHAFTS: stairs / lift landing points. (x, y) = where you stand at the stair/lift,
#         "via" = optional corridor-side point the landing is joined through.
# ENTRANCES: building doors to the outside.
# ---------------------------------------------------------------------------------------------
#   corridors : list of polylines [(x, y), ...]; lines that meet must share the exact point.
#   shafts    : {shaft: [landing (x, y), via points ..., ]} - the last point is joined to the
#               nearest corridor. Stairs/lift landing = where you stand at the stair/lift door.
#   entrances : {name: [outside point, via points ...]}
#   doors     : rooms whose opening the arc finder misses, read by eye from the picture
#               {code: (x, y) of the opening}. These are listed in needsCampusCheck.
#   open_area : rooms that are an open area with no door of their own: node at the room marker.
# Floors 0-3 follow the draft lines (tools/draft_graph.py) where they were right; changed:
# the lobby link now goes through the double door at x~44 instead of through the lift shaft,
# stairs are reached through their real doors, and the upper corridor in front of rooms 9-12
# is drawn (it was missing, those doors were joined through walls).
LAYOUT: dict[int, dict] = {
    -2: {
        "corridors": [
            [(42.3, 17.0), (42.3, 21.55), (42.3, 24.9), (50.0, 24.9)],     # N-S passage + top corridor
            [(42.3, 17.0), (72.3, 17.0)],                                   # lobby (glass door at x~64.9)
            [(72.3, 17.0), (72.3, 13.0), (72.3, 10.5), (83.5, 10.5), (91.2, 10.5)],  # south area
            [(83.5, 10.5), (83.5, 13.0), (86.75, 13.0)],                    # women's prayer screen
            [(91.2, 10.5), (91.2, 13.0), (87.95, 13.0)],                    # men's prayer screen
            [(40.0, 17.0), (40.0, 21.0), (14.0, 21.0)],                     # across the west hall (room 1)
            [(40.0, 17.0), (42.3, 17.0)],
        ],
        "shafts": {"W-STAIR": [(14.0, 19.7), (14.0, 21.0)], "LIFT": [(44.5, 21.55), (42.3, 21.55)],
                   "M-STAIR": [(61.3, 21.0), (60.6, 19.6), (60.6, 17.0)]},
        "doors": {"D-2-1": (41.0, 17.3), "D-2-2": (42.9, 25.0), "D-2-7": (78.2, 13.66)},
    },
    -1: {
        "corridors": [
            [(42.5, 17.6), (42.5, 21.5), (42.5, 24.4), (50.6, 24.4)],
            [(42.5, 17.6), (52.2, 17.6), (62.3, 17.6), (62.3, 11.7), (65.8, 11.7), (99.6, 11.7)],
            [(99.6, 11.7), (99.6, 8.2)],
            [(40.0, 17.6), (40.0, 21.0), (13.9, 21.0)],
            [(40.0, 17.6), (42.5, 17.6)],
        ],
        "shafts": {"W-STAIR": [(13.9, 19.4), (13.9, 21.0)], "LIFT": [(44.7, 21.5), (42.5, 21.5)],
                   "M-STAIR": [(61.3, 20.8), (60.6, 19.6), (60.6, 17.6)]},
        "doors": {"D-1-1": (41.3, 17.6), "D-1-2": (42.8, 25.6), "D-1-6": (52.1, 19.6), "DB022": (100.3, 8.2)},
    },
    0: {
        "corridors": [
            [(9.8, 21.9), (10.3, 21.9), (43.3, 21.9)],
            [(43.3, 21.9), (43.3, 25.7), (52.5, 25.7)],
            [(43.3, 21.9), (43.3, 17.1), (47.0, 17.1), (47.0, 16.5), (47.0, 9.0), (60.8, 9.0), (108.0, 9.0)],
            [(47.0, 16.5), (57.6, 16.5), (60.8, 16.5), (63.6, 16.5)],
            [(60.8, 16.5), (60.8, 9.0)],                                    # through the open hall, past the cafeteria
            [(57.6, 16.5), (57.6, 22.0), (55.2, 23.0), (55.2, 28.8)],     # north entrance hall
        ],
        "shafts": {"W-STAIR": [(10.3, 19.4), (10.3, 21.9)], "LIFT": [(45.2, 22.0), (43.3, 22.0)],
                   "M-STAIR": [(64.3, 21.3), (63.6, 19.7), (63.6, 16.5)]},
        "entrances": {"S-ENTRANCE": [(47.0, 4.3), (47.0, 9.0)], "N-ENTRANCE": [(55.2, 30.3), (55.2, 28.8)],
                      "W-ENTRANCE": [(8.4, 21.3), (9.8, 21.9)]},
        "open_area": ["D0-13"],
    },
    1: {
        "corridors": [
            [(8.0, 22.0), (10.4, 22.0), (43.3, 22.0)],
            [(43.3, 22.0), (43.3, 25.7), (52.5, 25.7)],
            [(43.3, 22.0), (43.3, 17.1), (46.5, 17.1), (46.5, 9.2), (63.6, 9.2), (108.0, 9.2)],
            [(63.6, 9.2), (63.6, 15.0)],
        ],
        "shafts": {"W-STAIR": [(10.4, 19.4), (10.4, 22.0)], "LIFT": [(45.2, 22.0), (43.3, 22.0)],
                   "M-STAIR": [(64.6, 17.0), (63.6, 15.4), (63.6, 15.0)]},
    },
    2: {
        "corridors": [
            [(8.0, 22.0), (10.4, 22.0), (43.3, 22.0)],
            [(43.3, 22.0), (43.3, 25.7), (52.5, 25.7)],
            [(43.3, 22.0), (43.3, 17.9), (46.5, 17.9), (46.5, 9.2), (63.6, 9.2), (108.0, 9.2)],
            [(63.6, 9.2), (63.6, 15.0)],
        ],
        "shafts": {"W-STAIR": [(10.4, 19.4), (10.4, 22.0)], "LIFT": [(45.2, 22.0), (43.3, 22.0)],
                   "M-STAIR": [(64.6, 17.0), (63.6, 15.4), (63.6, 15.0)]},
    },
    3: {
        "corridors": [
            [(8.5, 22.1), (10.4, 22.1), (43.3, 22.1)],
            [(43.3, 22.1), (43.3, 25.7), (52.3, 25.7)],
            [(43.3, 22.1), (43.3, 17.8), (63.2, 17.8), (97.5, 17.8)],
        ],
        "shafts": {"W-STAIR": [(10.4, 19.4), (10.4, 22.1)], "LIFT": [(45.2, 22.0), (43.3, 22.0)],
                   "M-STAIR": [(63.3, 20.8), (63.2, 19.7), (63.2, 17.8)]},
        "doors": {"D3-13": (74.1, 14.25), "D3-13.1": (54.0, 19.8)},
        "open_area": ["D3-13.2"],
    },
    4: {
        "corridors": [
            [(11.1, 18.3), (15.6, 18.3), (24.5, 18.3), (48.5, 18.3)],      # through the 24/7 workspace
            [(48.5, 22.2), (48.5, 18.3), (48.5, 15.2)],
            [(48.5, 15.2), (49.7, 15.2), (54.3, 15.0), (71.6, 15.0)],      # through the library
            [(54.3, 15.0), (54.6, 9.6)],
        ],
        "shafts": {"W-STAIR": [(11.1, 16.0), (11.1, 18.3)], "LIFT": [(54.3, 16.6), (54.3, 15.0)],
                   "M-STAIR": [(72.2, 18.4), (71.6, 17.4), (71.6, 15.0)]},
        "doors": {"D402": (15.5, 19.6)},
        "open_area": ["D4-6", "D4-8"],
    },
}
SHAFT_KIND = {"W-STAIR": "stairs", "M-STAIR": "stairs", "LIFT": "elevator"}
DOOR_SEARCH_M = 15.0  # a door is joined to a corridor at most this far away

# ---------------------------------------------------------------------------------------------
# picture helpers
# ---------------------------------------------------------------------------------------------


class Plan:
    """One floor picture with its metre mapping and masks."""

    def __init__(self, floor: int, bounds, rooms: list[dict]):
        self.floor = floor
        (self.y0, self.x0), (self.y1, self.x1) = bounds
        self.img = Image.open(PLANS / f"{floor}.png").convert("RGB")
        a = np.asarray(self.img).astype(np.int16)
        self.H, self.W = a.shape[:2]
        self.ppm = self.W / (self.x1 - self.x0)  # pixels per metre
        r, g, b = a[..., 0], a[..., 1], a[..., 2]
        lum = (r + g + b) / 3
        dark = (r < 110) & (b > 90) & (b - r > 35)
        # room markers (filled dark circles with a white number) are not walls
        self.markers = np.zeros_like(dark)
        lab, _ = ndi.label(dark)
        objs = ndi.find_objects(lab)
        for room in rooms:
            px, py = self.to_px(room["x"], room["y"])
            ix, iy = int(round(px)), int(round(py))
            if not (0 <= iy < self.H and 0 <= ix < self.W):
                continue
            w = int(0.6 * self.ppm)  # the centre can be inside the white number: look around it
            win = lab[max(0, iy - w):iy + w + 1, max(0, ix - w):ix + w + 1]
            ids = [i for i in np.unique(win) if i]
            for i in ids:
                sl = objs[i - 1]
                h, w = sl[0].stop - sl[0].start, sl[1].stop - sl[1].start
                if max(h, w) < 2.0 * self.ppm and 0.6 < h / max(w, 1) < 1.6:
                    self.markers[sl] |= lab[sl] == i
            # the white number inside the marker
            rr = int(1.0 * self.ppm)
            yy, xx = np.ogrid[-rr:rr + 1, -rr:rr + 1]
            disk = (xx * xx + yy * yy) <= (0.45 * self.ppm) ** 2
            ys, xs = slice(max(0, iy - rr), iy + rr + 1), slice(max(0, ix - rr), ix + rr + 1)
            d = disk[ys.start - (iy - rr):ys.stop - (iy - rr), xs.start - (ix - rr):xs.stop - (ix - rr)]
            if self.markers[iy, ix] or dark[iy, ix]:
                self.markers[ys, xs] |= d
        self.wall = dark & ~self.markers
        # door swings: thin light lines (not walls, not background), broken arcs closed up
        thin = (lum < 243) & ~dark
        thin = ndi.binary_closing(thin, iterations=3) & ~dark
        self.thin = thin & ~ndi.binary_dilation(self.wall, iterations=3) & ~ndi.binary_dilation(self.markers, iterations=5)

    # metre <-> pixel
    def to_px(self, x: float, y: float) -> tuple[float, float]:
        return (x - self.x0) * self.ppm, (self.y1 - y) * self.ppm

    def to_m(self, px: float, py: float) -> tuple[float, float]:
        return self.x0 + px / self.ppm, self.y1 - py / self.ppm

    def wall_hits(self, a, b, pad_m: float = 0.0) -> int:
        """Wall pixels met on the straight line a->b (metres). pad_m: skip that much at both ends."""
        (ax, ay), (bx, by) = self.to_px(*a), self.to_px(*b)
        L = math.hypot(bx - ax, by - ay)
        n = max(2, int(L / 1.5))
        skip = pad_m * self.ppm
        hits = 0
        for i in range(n + 1):
            t = i / n
            if t * L < skip or (1 - t) * L < skip:
                continue
            x, y = int(round(ax + (bx - ax) * t)), int(round(ay + (by - ay) * t))
            if 0 <= y < self.H and 0 <= x < self.W and self.wall[y, x]:
                hits += 1
        return hits


# ---------------------------------------------------------------------------------------------
# door detection
# ---------------------------------------------------------------------------------------------


def find_doors(plan: Plan) -> list[dict]:
    """Door openings found from the swing arcs. Returns dicts with px coords of the opening."""
    ppm = plan.ppm
    # swings are drawn dashed: group pieces that are close together, measure on the real pixels
    grouped, n = ndi.label(ndi.binary_dilation(plan.thin, iterations=5), structure=np.ones((3, 3)))
    lab = np.where(plan.thin, grouped, 0)
    objs = ndi.find_objects(lab, max_label=n)
    sizes = ndi.sum(np.ones(lab.shape), lab, range(1, n + 1))
    W, H, wall = plan.W, plan.H, plan.wall
    doors = []
    for i, sl in enumerate(objs):
        if sl is None:
            continue
        ya, yb, xa, xb = sl[0].start, sl[0].stop, sl[1].start, sl[1].stop
        h, w = yb - ya, xb - xa
        big, small = max(w, h), min(w, h)
        if not (0.5 * ppm <= big <= 2.3 * ppm and small >= 0.4 * ppm):
            continue
        if big / small > 2.4 or sizes[i] / (w * h) > 0.35:
            continue
        reach, depth, inset = int(0.4 * ppm), int(0.45 * ppm), int(0.15 * ppm)

        def end_density(line_wall: np.ndarray, lo: int, hi: int) -> tuple[float, float, int]:
            """line_wall: rows = offsets from the side, cols = position along the side (with margin
            'reach' at both ends). Best row where wall continues beyond both ends of the arc."""
            # an opening = wall beyond both ends, (almost) no wall in between
            best, best_score = (0.0, 0.0, 0), -1.0
            for k in range(line_wall.shape[0]):
                row = line_wall[k]
                left = float(row[:reach].mean())
                right = float(row[-reach:].mean())
                mid = float(row[reach + 3:-reach - 3].mean()) if row.size > 2 * reach + 6 else 1.0
                score = min(left, right) - 2 * mid
                if score > best_score:
                    best, best_score = (left - 2 * mid, right - 2 * mid, k), score
            return best

        def strip(axis_h: bool, fixed0: int, fixed1: int, a0: int, a1: int) -> np.ndarray:
            """wall pixels of rows fixed0..fixed1 (offsets) x along a0-reach..a1+reach."""
            lo, hi = a0 - reach, a1 + reach
            if axis_h:
                ys = np.clip(np.arange(fixed0, fixed1), 0, H - 1)
                xs = np.clip(np.arange(lo, hi), 0, W - 1)
                return wall[np.ix_(ys, xs)]
            ys = np.clip(np.arange(lo, hi), 0, H - 1)
            xs = np.clip(np.arange(fixed0, fixed1), 0, W - 1)
            return wall[np.ix_(ys, xs)].T

        # each side: rows from 'inset' inside the box to 'depth' outside it; ends must be wall
        sides = {}
        s = strip(True, ya - depth, ya + inset, xa, xb)[::-1]  # row 0 = inside, going up/out
        sides["top"] = end_density(s, 0, 0) + (ya + inset - 1,)
        s = strip(True, yb - inset, yb + depth, xa, xb)
        sides["bottom"] = end_density(s, 0, 0) + (yb - inset,)
        s = strip(False, xa - depth, xa + inset, ya, yb)[::-1]
        sides["left"] = end_density(s, 0, 0) + (xa + inset - 1,)
        s = strip(False, xb - inset, xb + depth, ya, yb)
        sides["right"] = end_density(s, 0, 0) + (xb - inset,)
        side, (d1, d2, k, base) = max(sides.items(), key=lambda kv: min(kv[1][:2]) + 0.1 * max(kv[1][:2]))
        if min(d1, d2) < 0.15:
            continue
        horizontal = side in ("top", "bottom")
        if horizontal:
            line = base - k if side == "top" else base + k
            cx, cy = (xa + xb) / 2, line
            normal = (0.0, 1.0 if side == "top" else -1.0)  # points into the swing side
            width = w
        else:
            line = base - k if side == "left" else base + k
            cx, cy = line, (ya + yb) / 2
            normal = (1.0 if side == "left" else -1.0, 0.0)
            width = h
        doors.append({"px": (cx, cy), "normal": normal, "horizontal": horizontal, "widthPx": width,
                      "bbox": (xa, ya, xb, yb), "score": round(min(d1, d2), 2), "double": big / small > 1.6})
    # drop duplicates (two pieces of the same swing)
    doors.sort(key=lambda d: -d["score"])
    kept: list[dict] = []
    for d in doors:
        if all(math.dist(d["px"], k["px"]) > 0.6 * ppm for k in kept):
            kept.append(d)
    return kept


def label_space(plan: Plan, doors: list[dict], use_thin: bool = True) -> np.ndarray:
    """Free space between walls, with every found door opening closed, labelled.
    use_thin=False: only thick walls separate spaces (for rooms cut up by seating rows/furniture)."""
    # walls + thin lines (windows, glass, railings, swings) separate spaces; openings closed below
    thin = plan.thin.copy() if use_thin else np.zeros_like(plan.thin)
    m = int(0.15 * plan.ppm)
    for door in doors:  # the swing itself must not cut the room into pieces
        xa, ya, xb, yb = door["bbox"]
        thin[max(0, ya - m):yb + m, max(0, xa - m):xb + m] = False
    block = ndi.binary_dilation(plan.wall | thin, iterations=2)
    img = Image.fromarray(np.zeros((plan.H, plan.W), np.uint8))
    d = ImageDraw.Draw(img)
    ext = 0.25 * plan.ppm
    for door in doors:
        cx, cy = door["px"]
        hw = door["widthPx"] / 2 + ext
        if door["horizontal"]:
            d.line([(cx - hw, cy), (cx + hw, cy)], fill=1, width=7)
        else:
            d.line([(cx, cy - hw), (cx, cy + hw)], fill=1, width=7)
    block |= np.asarray(img).astype(bool)
    lab, _ = ndi.label(~block)
    return lab


def label_at(lab: np.ndarray, px, py, plan: Plan, r_m: float = 0.0) -> int:
    """Most common free-space label at a point (or on a small ring around it)."""
    ix, iy = int(round(px)), int(round(py))
    if 0 <= iy < plan.H and 0 <= ix < plan.W and lab[iy, ix] and r_m == 0:
        return int(lab[iy, ix])
    votes: dict[int, int] = {}
    for rr in ([r_m] if r_m else [0.3, 0.6, 0.9, 1.2]):
        for k in range(24):
            ang = 2 * math.pi * k / 24
            x, y = int(round(px + math.cos(ang) * rr * plan.ppm)), int(round(py + math.sin(ang) * rr * plan.ppm))
            if 0 <= y < plan.H and 0 <= x < plan.W and lab[y, x]:
                votes[int(lab[y, x])] = votes.get(int(lab[y, x]), 0) + 1
        if votes:
            break
    return max(votes, key=votes.get) if votes else 0


# ---------------------------------------------------------------------------------------------
# graph building
# ---------------------------------------------------------------------------------------------


def seg_project(p, a, b):
    ax, ay = a
    bx, by = b
    dx, dy = bx - ax, by - ay
    L2 = dx * dx + dy * dy
    t = 0.0 if L2 == 0 else max(0.0, min(1.0, ((p[0] - ax) * dx + (p[1] - ay) * dy) / L2))
    q = (ax + t * dx, ay + t * dy)
    return t, q, math.dist(p, q)


def draft_door_positions(campus: dict) -> dict[str, tuple[float, float]]:
    """Where tools/draft_graph.py put each door (floors 0-3), without running it."""
    import draft_graph as dg  # same folder; importing does not write anything

    out = {}
    for floor, lay in dg.LAYOUT.items():
        wy, gy = lay["west_y"], lay["gallery_y"]
        segments = [((dg.WEST_X[0], wy), (dg.WEST_X[1], wy)), ((dg.LOBBY_X, wy), (dg.LOBBY_X, gy)),
                    ((dg.LOBBY_X, gy), (lay["east_x"], gy))]
        for loc in campus["locations"]:
            if loc["floor"] != floor:
                continue
            p = (loc["x"], loc["y"])
            q, d = dg.seg_project(p, *min(segments, key=lambda ab: dg.seg_project(p, *ab)[1]))
            if d > dg.DOOR_OFFSET:
                ux, uy = (p[0] - q[0]) / d, (p[1] - q[1]) / d
                out[loc["code"]] = (q[0] + ux * dg.DOOR_OFFSET, q[1] + uy * dg.DOOR_OFFSET)
            else:
                out[loc["code"]] = p
    return out


class Builder:
    def __init__(self):
        self.nodes: list[dict] = []
        self.edges: list[dict] = []
        self.by_id: dict[str, dict] = {}

    def node(self, floor, x, y, kind, accessible=True, room=None, ref=None) -> str:
        nid = f"D{floor}-{kind[:3]}-{len(self.nodes)}"
        n = {"id": nid, "floor": floor, "x": round(x, 2), "y": round(y, 2), "kind": kind,
             "accessible": accessible, "room": room, "refCode": ref}
        self.nodes.append(n)
        self.by_id[nid] = n
        return nid

    def edge(self, a, b, kind="walk", accessible=True, weight=None):
        if a == b:
            return
        na, nb = self.by_id[a], self.by_id[b]
        w = weight if weight is not None else max(0.1, math.dist((na["x"], na["y"]), (nb["x"], nb["y"])))
        self.edges.append({"from": a, "to": b, "kind": kind, "weightM": round(w, 2), "accessible": accessible})


class FloorNet:
    """Corridor lines of one floor; things are attached to it, then it is cut into nodes."""

    def __init__(self, floor: int, plan: Plan, polylines):
        self.floor, self.plan = floor, plan
        self.segs = [(pl[i], pl[i + 1]) for pl in polylines for i in range(len(pl) - 1)]
        self.on: list[list[tuple[float, tuple[float, float], str | None]]] = [[] for _ in self.segs]

    def nearest(self, p, clear=True):
        """Nearest corridor point reachable from p in a straight line (no wall in between)."""
        found = sorted(((seg_project(p, a, b), i) for i, (a, b) in enumerate(self.segs)), key=lambda r: r[0][2])
        for (t, q, d), i in found:
            if clear and d > DOOR_SEARCH_M:
                break
            if not clear or self.plan.wall_hits(p, q, pad_m=0.12) == 0:
                return i, t, q, d
        return None

    def attach(self, seg_i, t, q, node_id):
        self.on[seg_i].append((t, q, node_id))

    def build(self, B: Builder):
        at: dict[tuple[float, float], str] = {}

        def corridor_node(x, y):
            key = (round(x * 4) / 4, round(y * 4) / 4)
            if key not in at:
                at[key] = B.node(self.floor, x, y, "corridor")
            return at[key]

        for i, (a, b) in enumerate(self.segs):
            pts = sorted(self.on[i] + [(0.0, a, None), (1.0, b, None)], key=lambda r: r[0])
            prev = None
            for _t, (x, y), other in pts:
                cid = corridor_node(x, y)
                if other:
                    B.edge(other, cid)
                if prev:
                    B.edge(prev, cid)
                prev = cid


EXTRA_CHECKS = [
    "Floor -2: the route to the prayer rooms, room 7 (Depo) and room 10 goes through the open area south "
    "of the lobby (garage side, glass double door at x~72): check that it is open to students and step-free.",
    "Floor -2: CB204 (atelier) has no door on the plan; where is its entrance?",
    "Floor 0: three entrances (south main door, north double door, west side door by the stairs): check "
    "which are in use and which are step-free.",
    "Floor 4: the library and the 24/7 workspace are open plan; their nodes sit at the room markers. Check the "
    "library entrance/gates and whether the 24/7 area is reached through the library.",
    "Floors 0-2: the gallery in front of the big rooms (y~9) and floor 3's corridor (y~17.8) are assumed "
    "walkable end to end.",
]


def build(make_images: bool = True) -> dict:
    # LAYOUT below was read in metres of the old (0.065 m/pt) calibration. Work in that frame and
    # convert the finished graph to the current calibration (tools/frame.py).
    conv = Convert(BLOCK)
    campus = conv.campus_to_legacy(json.loads(CAMPUS.read_text(encoding="utf-8")))
    draft_pos = draft_door_positions(campus)
    B = Builder()
    shafts: dict[str, dict[int, str]] = {k: {} for k in SHAFT_KIND}
    check: list[str] = [
        "ALL accessible flags are assumed (stairs = false, everything else = true): check every lift, "
        "door width, threshold, ramp and the step-free route on every floor (S-09).",
        "Shafts W-STAIR, M-STAIR and LIFT are assumed to serve every floor -2..4 and to be the same "
        "shaft on each floor: check that each stair/lift really stops on every floor.",
        "Floors -2, -1 and 4 are not aligned (calibration.json aligned=false): their metres are in their "
        "own frame. Only the links through the shafts connect them; align them during S-04.",
        "Rooms with two doors (amphitheatres, big rooms) have ONE door node (the found door nearest the "
        "room marker); add the second door in /author/graph if needed.",
    ]
    report: dict[int, dict] = {}
    for fl in sorted(campus["floors"], key=lambda f: f["floor"]):
        f = fl["floor"]
        lay = LAYOUT[f]
        rooms = [l for l in campus["locations"] if l["floor"] == f]
        plan = Plan(f, fl["bounds"], rooms)
        found = find_doors(plan)
        labs = [label_space(plan, found), label_space(plan, found, use_thin=False)]
        net = FloorNet(f, plan, lay["corridors"])
        rep = report.setdefault(f, {"found": [], "manual": [], "open": [], "fallback": [], "shared": [],
                                    "wall": [], "doorsDetected": len(found)})

        # corridor lines must not cross walls
        for a, b in net.segs:
            if plan.wall_hits(a, b) > 0:
                rep["wall"].append(f"corridor {a}->{b}")

        # Two ways to cut the floor into spaces: walls + thin lines (normal), and thick walls only
        # (for rooms that seating rows or furniture lines cut into strips, e.g. amphitheatres).
        corr, room_label, count = [], [], []
        for li, lab in enumerate(labs):
            cl = set()
            for a, b in net.segs:
                n = max(2, int(math.dist(a, b) / 0.5))
                for k in range(n + 1):
                    x, y = a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n
                    px, py = plan.to_px(x, y)
                    ix, iy = int(round(px)), int(round(py))
                    if 0 <= iy < plan.H and 0 <= ix < plan.W and lab[iy, ix]:  # exact pixel only
                        cl.add(int(lab[iy, ix]))
            corr.append(cl)
            rlab = {r["code"]: label_at(lab, *plan.to_px(r["x"], r["y"]), plan) for r in rooms}
            room_label.append(rlab)
            cnt: dict[int, int] = {}
            for L in rlab.values():
                cnt[L] = cnt.get(L, 0) + 1
            count.append(cnt)
            # the spaces on both sides of every found door
            for d in found:
                nx, ny = d["normal"]
                cx, cy = d["px"]
                off = 0.5 * plan.ppm
                d.setdefault("sides", []).append((label_at(lab, cx + nx * off, cy + ny * off, plan, 0.15),
                                                  label_at(lab, cx - nx * off, cy - ny * off, plan, 0.15)))
                d["m"] = plan.to_m(cx, cy)

        def connect(door_id, p, normal_px=None):
            """Join a door node to the corridor by the shortest wall-free way: straight to the
            nearest corridor point, or first a short step straight out of the door."""
            options = []
            hit = net.nearest(p)
            if hit:
                options.append((hit[3], None, hit))
            tries = ([normal_px] if normal_px else []) + [(1, 0), (-1, 0), (0, 1), (0, -1)]
            for nx, ny in tries:
                for step in (0.7, 1.2):
                    fpt = (p[0] + nx * step, p[1] - ny * step)  # picture normal (y down) -> metres (y up)
                    if plan.wall_hits(p, fpt, pad_m=0.1):
                        continue
                    h2 = net.nearest(fpt)
                    if h2:
                        options.append((step + h2[3] + 0.3, fpt, h2))  # small penalty for the extra bend
            if not options:
                return False
            _, fpt, (i, t, q, _) = min(options, key=lambda o: o[0])
            if fpt is None:
                net.attach(i, t, q, door_id)
            else:
                front = B.node(f, *fpt, "corridor")
                B.edge(door_id, front)
                net.attach(i, t, q, front)
            return True

        # match rooms to found doors: first with the normal spaces, then walls-only for the rest
        used: set[int] = set()
        chosen: dict[str, tuple] = {}
        for li in range(len(labs)):
            for r in rooms:
                code, marker = r["code"], (r["x"], r["y"])
                if code in chosen or code in lay.get("open_area", []) or code in lay.get("doors", {}):
                    continue
                rl = room_label[li][code]
                if not rl or rl in corr[li]:
                    continue
                cands = []
                for k, d in enumerate(found):
                    sides = d["sides"][li]
                    if k in used or rl not in sides or sides[0] == sides[1]:
                        continue
                    other = sides[1] if sides[0] == rl else sides[0]
                    cands.append((0 if other in corr[li] else 1, math.dist(d["m"], marker), k))
                if not cands:
                    continue
                _, _, k = min(cands)
                if count[li].get(rl, 0) == 1:
                    used.add(k)
                else:
                    rep["shared"].append(code)
                d = found[k]
                nx, ny = d["normal"]  # points into side 0; we want the side that is not the room
                chosen[code] = (d["m"], (nx, ny) if d["sides"][li][0] != rl else (-nx, -ny))

        for r in rooms:
            code, marker = r["code"], (r["x"], r["y"])
            normal = None
            if code in lay.get("open_area", []):
                pos, how = marker, "open"
            elif code in lay.get("doors", {}):
                pos, how = lay["doors"][code], "manual"
            elif code in chosen:
                (pos, normal), how = chosen[code], "found"
            else:
                how = "fallback"
                pos = draft_pos[code] if code in draft_pos else net.nearest(marker, clear=False)[2]
            door_id = B.node(f, *pos, "door", room=code)
            if not connect(door_id, pos, normal):  # keep the graph connected, but say so
                i, t, q, _ = net.nearest(pos, clear=False)
                net.attach(i, t, q, door_id)
                rep["wall"].append(f"door {code} joined through a wall")
            rep[how].append(code)

        # stairs and lift: landing -> via points -> corridor
        for shaft, path in lay["shafts"].items():
            kind = SHAFT_KIND[shaft]
            acc = kind != "stairs"
            sid = B.node(f, *path[0], kind, accessible=acc, ref=f"{BLOCK}-{f}-{shaft}")
            prev = sid
            for pt in path[1:-1]:
                vid = B.node(f, *pt, "corridor")
                B.edge(prev, vid)
                prev = vid
            for a, b in zip(path, path[1:]):
                if plan.wall_hits(a, b, pad_m=0.1):
                    rep["wall"].append(f"{shaft} path {a}->{b}")
            i, t, q, _ = net.nearest(path[-1], clear=False)
            net.attach(i, t, q, prev)
            shafts[shaft][f] = sid
        for name, path in lay.get("entrances", {}).items():
            eid = B.node(f, *path[0], "entrance", ref=f"{BLOCK}-{f}-{name}")
            for a, b in zip(path, path[1:]):
                if plan.wall_hits(a, b, pad_m=0.1):
                    rep["wall"].append(f"{name} path {a}->{b}")
            i, t, q, _ = net.nearest(path[-1], clear=False)
            net.attach(i, t, q, eid)
        net.build(B)
        rep["_plan"], rep["_found"] = plan, found

    # vertical links through the same shafts (consecutive floors)
    for shaft, per_floor in shafts.items():
        fl = sorted(per_floor)
        for f1, f2 in zip(fl, fl[1:]):
            if SHAFT_KIND[shaft] == "elevator":
                B.edge(per_floor[f1], per_floor[f2], "elevator", True, weight=3.0)
            else:
                B.edge(per_floor[f1], per_floor[f2], "stairs", False, weight=5.0)

    # stairs nodes/edges are never accessible; drop duplicate edges
    stairs_ids = {n["id"] for n in B.nodes if n["kind"] == "stairs"}
    seen, uniq = set(), []
    for e in B.edges:
        if e["from"] in stairs_ids or e["to"] in stairs_ids:
            e["accessible"] = False
        k = tuple(sorted((e["from"], e["to"])))
        if k not in seen:
            seen.add(k)
            uniq.append(e)

    # what only a person can confirm
    for f in sorted(report):
        rep = report[f]
        if rep["manual"]:
            check.append(f"Floor {f}: door read by eye from the plan (no swing arc found): {', '.join(rep['manual'])}.")
        if rep["open"]:
            check.append(f"Floor {f}: open area, node at the room marker (no door of its own): {', '.join(rep['open'])}.")
        if rep["fallback"]:
            check.append(f"Floor {f}: door NOT found on the plan, kept at the draft / nearest-corridor spot: "
                         f"{', '.join(rep['fallback'])}.")
        if rep["shared"]:
            check.append(f"Floor {f}: several rooms share one space on the plan, the door may belong to a "
                         f"neighbour: {', '.join(rep['shared'])}.")
        if rep["wall"]:
            check.append(f"Floor {f}: line crosses a wall on the picture: {'; '.join(rep['wall'])}.")
    check += EXTRA_CHECKS

    graph = {"block": BLOCK, "version": 2, "draft": True,
             "_note": "DRAFT from tools/refine_graph.py: doors moved to the swing arcs found on the floor "
                      "pictures, floors -2, -1 and 4 drawn. Still check it on campus and in /author/graph.",
             "needsCampusCheck": check, "nodes": B.nodes, "edges": uniq}
    if make_images:
        draw_checks(graph, report, campus)  # drawn in the old frame, same picture
    graph = to_current_frame(graph, conv)
    for out in OUTS:
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(graph, indent=1, ensure_ascii=False), encoding="utf-8")
    for f in sorted(report):
        r = report[f]
        print(f"floor {f:>2}: arcs {r['doorsDetected']:>2} | doors found {len(r['found']):>2}, by eye {len(r['manual'])}, "
              f"open {len(r['open'])}, NOT found {len(r['fallback'])} {r['fallback'] or ''}"
              f"{' shared ' + str(r['shared']) if r['shared'] else ''}"
              f"{' | WALL: ' + '; '.join(r['wall']) if r['wall'] else ''}")
    print(f"graph: {len(B.nodes)} nodes, {len(uniq)} edges -> {', '.join(str(o.relative_to(ROOT)) for o in OUTS)}")
    return graph


def to_current_frame(graph: dict, conv: "Convert") -> dict:
    """Move every node to the current calibration; walking edges get their new length."""
    g = json.loads(json.dumps(graph))
    nodes = {}
    for n in g["nodes"]:
        x, y = conv.to_current(n["floor"], n["x"], n["y"])
        n["x"], n["y"] = round(x, 2), round(y, 2)
        nodes[n["id"]] = n
    for e in g["edges"]:
        a, b = nodes[e["from"]], nodes[e["to"]]
        if a["floor"] == b["floor"]:
            e["weightM"] = round(max(0.1, math.dist((a["x"], a["y"]), (b["x"], b["y"]))), 2)
    return g


# ---------------------------------------------------------------------------------------------
# check pictures
# ---------------------------------------------------------------------------------------------


def draw_checks(graph: dict, report: dict, campus: dict, scale: float = 0.35) -> None:
    CHECKS.mkdir(parents=True, exist_ok=True)
    nodes = {n["id"]: n for n in graph["nodes"]}
    colours = {"door": (220, 0, 0), "corridor": (0, 110, 255), "junction": (0, 0, 160), "stairs": (0, 160, 0),
               "elevator": (190, 0, 190), "entrance": (255, 130, 0)}
    for f, rep in report.items():
        plan: Plan = rep["_plan"]
        im = plan.img.resize((int(plan.W * scale), int(plan.H * scale)))
        d = ImageDraw.Draw(im)

        def P(x, y):
            px, py = plan.to_px(x, y)
            return px * scale, py * scale

        for door in rep["_found"]:  # every swing arc found (grey box)
            xa, ya, xb, yb = door["bbox"]
            d.rectangle([xa * scale, ya * scale, xb * scale, yb * scale], outline=(170, 170, 170))
        for e in graph["edges"]:
            a, b = nodes[e["from"]], nodes[e["to"]]
            if a["floor"] == f and b["floor"] == f:
                bad = plan.wall_hits((a["x"], a["y"]), (b["x"], b["y"]), pad_m=0.12) > 0
                d.line([P(a["x"], a["y"]), P(b["x"], b["y"])], fill=(255, 0, 0) if bad else (0, 150, 255), width=3)
        for n in graph["nodes"]:
            if n["floor"] != f:
                continue
            x, y = P(n["x"], n["y"])
            r = 3 if n["kind"] == "corridor" else 6
            d.ellipse([x - r, y - r, x + r, y + r], fill=colours[n["kind"]])
            label = n.get("room") or (n.get("refCode") or "").replace(f"{BLOCK}-{f}-", "")
            if label:
                d.text((x + 6, y - 13), label, fill=(160, 0, 0) if n["kind"] == "door" else (0, 100, 0))
        how = {c: k for k in ("found", "manual", "open", "fallback") for c in rep[k]}
        for loc in campus["locations"]:
            if loc["floor"] == f and how.get(loc["code"]) in ("fallback", "manual", "open"):
                x, y = P(loc["x"], loc["y"])
                d.text((x - 10, y + 14), how[loc["code"]].upper(), fill=(255, 100, 0))
        d.text((8, 8), f"D block floor {f} - tools/refine_graph.py (red line = crosses a wall)", fill=(0, 0, 0))
        im.save(CHECKS / f"{f}.png")


def main() -> None:
    ap = argparse.ArgumentParser(description="Refine the D-block walking graph from the floor pictures.")
    ap.add_argument("--no-images", action="store_true", help="do not write _checks/D/<floor>.png")
    args = ap.parse_args()
    build(make_images=not args.no_images)


if __name__ == "__main__":
    main()
