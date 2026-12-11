"""Room rectangles in metres for the schematic map (frontend/src/map/SchematicMap.tsx).

From the walls (<floor>.walls.json, tools/extract_walls.py): draw the walls on a grid, close the
door openings (walls grown by 0.55 m, then 0.9 m, then 1.4 m for rooms with wide openings),
flood-fill from each room's anchor and keep the bounding box of the filled area. A fill that leaks
(open halls, corridors) falls back to a small box around the anchor.
Adds "rooms": {code: [x0, y0, x1, y1]} to frontend/public/floorplans/<block>/<floor>.walls.json.
Usage: python tools/extract_room_boxes.py   (after tools/extract_walls.py)
"""
from __future__ import annotations

import json
from collections import deque
from pathlib import Path

import numpy as np
from scipy import ndimage as ndi

ROOT = Path(__file__).resolve().parents[1]
CELL = 0.15            # grid cell, metres
CLOSINGS = (0.55, 0.9, 1.4)  # metres the walls are grown by to close doors, tried in order
MAX_AREA = 450.0       # m2: a larger fill is not one room (it leaked into a corridor)
MIN_AREA = 2.0         # m2
FALLBACK = 2.4         # m: half width of the fallback box


class Grid:
    def __init__(self, floor: dict, rects: list):
        (self.y0, self.x0), (self.y1, self.x1) = floor["bounds"]
        self.nx = int((self.x1 - self.x0) / CELL) + 2
        self.ny = int((self.y1 - self.y0) / CELL) + 2
        self.walls = np.zeros((self.ny, self.nx), bool)
        for a, b, c, d in rects:
            i0, i1 = int((self.y1 - d) / CELL), int((self.y1 - b) / CELL) + 1
            j0, j1 = int((a - self.x0) / CELL), int((c - self.x0) / CELL) + 1
            self.walls[max(i0, 0):i1, max(j0, 0):j1] = True

    def cell(self, x: float, y: float) -> tuple[int, int]:
        i, j = int((self.y1 - y) / CELL), int((x - self.x0) / CELL)
        return min(max(i, 0), self.ny - 1), min(max(j, 0), self.nx - 1)

    def free_cell(self, closed: np.ndarray, x: float, y: float, win: int = 12) -> tuple[int, int] | None:
        """The anchor's cell, or the nearest cell that is not on a (grown) wall."""
        ci, cj = self.cell(x, y)
        if not closed[ci, cj]:
            return ci, cj
        i0, j0 = max(ci - win, 0), max(cj - win, 0)
        free = np.argwhere(~closed[i0:ci + win + 1, j0:cj + win + 1])
        if not len(free):
            return None
        k = np.argmin(((free - [ci - i0, cj - j0]) ** 2).sum(1))
        return int(free[k][0] + i0), int(free[k][1] + j0)

    def box(self, x: float, y: float, close_m: float) -> list[float] | None:
        r = int(round(close_m / CELL))
        closed = ndi.binary_dilation(self.walls, structure=np.ones((2 * r + 1, 2 * r + 1), bool))
        start = self.free_cell(closed, x, y)
        if not start:
            return None
        ci, cj = start
        limit = MAX_AREA / CELL / CELL
        seen = np.zeros_like(closed)
        seen[ci, cj] = True
        q = deque([(ci, cj)])
        n, imin, imax, jmin, jmax = 0, ci, ci, cj, cj
        while q and n <= limit:
            i, j = q.popleft()
            n += 1
            imin, imax, jmin, jmax = min(imin, i), max(imax, i), min(jmin, j), max(jmax, j)
            for a, b in ((i + 1, j), (i - 1, j), (i, j + 1), (i, j - 1)):
                if 0 <= a < self.ny and 0 <= b < self.nx and not seen[a, b] and not closed[a, b]:
                    seen[a, b] = True
                    q.append((a, b))
        if n > limit or n * CELL * CELL < MIN_AREA:
            return None
        # grow back by the closing margin so the box meets the walls
        return [self.x0 + (jmin - r) * CELL, self.y1 - (imax + 1 + r) * CELL, self.x0 + (jmax + 1 + r) * CELL, self.y1 - (imin - r) * CELL]

    def rays(self, x: float, y: float, close_m: float = 1.4, reach_m: float = 25.0) -> list[float] | None:
        """Rectangular rooms with wide openings: walk left/right/up/down from the anchor to the walls."""
        r = int(round(close_m / CELL))
        closed = ndi.binary_dilation(self.walls, structure=np.ones((2 * r + 1, 2 * r + 1), bool))
        start = self.free_cell(closed, x, y, win=16)
        if not start:
            return None
        ci, cj = start
        reach = int(reach_m / CELL)
        ext = []
        for di, dj in ((0, -1), (0, 1), (-1, 0), (1, 0)):
            k = 0
            while k < reach:
                a, b = ci + di * (k + 1), cj + dj * (k + 1)
                if not (0 <= a < self.ny and 0 <= b < self.nx) or closed[a, b]:
                    break
                k += 1
            if k >= reach:
                return None
            ext.append(k)
        left, right, up, down = ext
        return [self.x0 + (cj - left - r) * CELL, self.y1 - (ci + down + 1 + r) * CELL, self.x0 + (cj + right + 1 + r) * CELL, self.y1 - (ci - up - r) * CELL]


def main() -> None:
    campus = json.loads((ROOT / "frontend/src/data/campus.D.json").read_text(encoding="utf-8"))
    for fl in campus["floors"]:
        f = fl["floor"]
        path = ROOT / f"frontend/public/floorplans/D/{f}.walls.json"
        data = json.loads(path.read_text(encoding="utf-8"))
        grid = Grid(fl, data["rects"])
        rooms, ok = {}, 0
        here = [l for l in campus["locations"] if l["floor"] == f]

        def alone(loc: dict, b: list[float] | None) -> list[float] | None:
            """A room's box may not contain another room's marker (sub-rooms like D3-13.1 excepted)."""
            if not b:
                return None
            for o in here:
                if o is loc or o["code"].startswith(loc["code"] + ".") or loc["code"].startswith(o["code"] + "."):
                    continue
                if b[0] + 0.3 < o["x"] < b[2] - 0.3 and b[1] + 0.3 < o["y"] < b[3] - 0.3:
                    return None
            return b

        for loc in here:
            tries = [lambda c=c: grid.box(loc["x"], loc["y"], c) for c in CLOSINGS] + [lambda: grid.rays(loc["x"], loc["y"])]
            box = next((b for b in (alone(loc, t()) for t in tries) if b), None)
            if box:
                ok += 1
            else:
                box = [loc["x"] - FALLBACK, loc["y"] - FALLBACK * 0.7, loc["x"] + FALLBACK, loc["y"] + FALLBACK * 0.7]
            rooms[loc["code"]] = [round(v, 2) for v in box]
        data["rooms"] = rooms
        path.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")
        print(f"floor {f:>2}: {ok}/{len(rooms)} rooms boxed from the walls, the rest get a small box")


if __name__ == "__main__":
    main()
