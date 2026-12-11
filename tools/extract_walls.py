"""Walls of each floor as rectangles in metres, for the 3D floor view (frontend/src/map/Map3D.tsx).

The official plans draw walls as thick dark-blue lines (RGB about 16,80,128) in a raster picture.
  1. take the dark-blue pixels of data/floorplans/<block>/<level>.png,
  2. erase the numbered room circles (same blue; their centres are the room anchors),
  3. put a grid of CELL metres over it; a cell is wall if enough of it is dark blue,
  4. merge wall cells into as few rectangles as possible (row runs, then equal runs below),
  5. convert to the app's metres with the same calibration as tools/build_web_data.py.
Writes frontend/public/floorplans/<block>/<level>.walls.json  {"floor", "cell", "rects": [[x0,y0,x1,y1],...]}

Usage: python tools/extract_walls.py [--block D]
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

from frame import Frame

ROOT = Path(__file__).resolve().parents[1]
CELL_M = 0.12          # grid cell, metres
FILL = 0.33            # share of dark-blue pixels that makes a cell a wall
CIRCLE_R_PT = 12.0     # radius of the numbered room circles, PDF points


def wall_mask(png: Path, rooms: list[dict], px_per_pt: float) -> np.ndarray:
    rgb = np.asarray(Image.open(png).convert("RGB")).astype(np.int16)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    mask = (r < 70) & (g > 50) & (g < 125) & (b > 95) & (b < 175) & (b - r > 60)
    h, w = mask.shape
    yy, xx = np.ogrid[:h, :w]
    rad = CIRCLE_R_PT * px_per_pt
    for room in rooms:
        for ax, ay in room["anchors"]:
            cx, cy = ax * px_per_pt, ay * px_per_pt
            x0, x1 = int(max(cx - rad - 2, 0)), int(min(cx + rad + 3, w))
            y0, y1 = int(max(cy - rad - 2, 0)), int(min(cy + rad + 3, h))
            sub = (xx[:, x0:x1] - cx) ** 2 + (yy[y0:y1, :] - cy) ** 2 <= rad**2
            mask[y0:y1, x0:x1][sub] = False
    # numbered circles whose centre is not exactly the anchor: small, roughly square, ring-shaped blobs
    lab, n = ndi.label(mask)
    for i, sl in enumerate(ndi.find_objects(lab), start=1):
        hh, ww = sl[0].stop - sl[0].start, sl[1].stop - sl[1].start
        if max(hh, ww) <= 2.6 * rad and 0.75 < hh / max(ww, 1) < 1.33:
            fill = (lab[sl] == i).sum() / (hh * ww)
            if fill < 0.62:  # a ring, not a solid wall stub
                mask[sl][lab[sl] == i] = False
    return mask


def to_cells(mask: np.ndarray, cell_px: float) -> np.ndarray:
    h, w = mask.shape
    ny, nx = int(h // cell_px), int(w // cell_px)
    ys = (np.arange(ny + 1) * cell_px).astype(int)
    xs = (np.arange(nx + 1) * cell_px).astype(int)
    ii = np.cumsum(np.cumsum(np.pad(mask, ((1, 0), (1, 0))).astype(np.int32), 0), 1)  # integral image
    s = ii[ys[1:]][:, xs[1:]] - ii[ys[:-1]][:, xs[1:]] - ii[ys[1:]][:, xs[:-1]] + ii[ys[:-1]][:, xs[:-1]]
    area = np.outer(np.diff(ys), np.diff(xs))
    return s >= FILL * area


def rectangles(cells: np.ndarray) -> list[tuple[int, int, int, int]]:
    """Greedy: runs per row, a run continues downwards while the next row has the same run."""
    open_runs: dict[tuple[int, int], int] = {}  # (x0, x1) -> start row
    out = []
    for y in range(cells.shape[0] + 1):
        runs = set()
        if y < cells.shape[0]:
            row = cells[y]
            x = 0
            while x < len(row):
                if row[x]:
                    x0 = x
                    while x < len(row) and row[x]:
                        x += 1
                    runs.add((x0, x))
                else:
                    x += 1
        for run in list(open_runs):
            if run not in runs:
                out.append((run[0], open_runs.pop(run), run[1], y))
        for run in runs:
            open_runs.setdefault(run, y)
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--block", default="D")
    b = ap.parse_args().block
    plans = ROOT / "data" / "floorplans" / b
    frame = Frame(json.loads((plans / "calibration.json").read_text(encoding="utf-8")), plans)
    out_dir = ROOT / "frontend" / "public" / "floorplans" / b
    for meta_file in sorted(plans.glob("*.meta.json"), key=lambda p: int(p.name.split(".")[0])):
        lv = int(meta_file.name.split(".")[0])
        meta = json.loads(meta_file.read_text(encoding="utf-8"))
        ppt = meta["px_per_pt"]
        crop = meta["crop_pt"]
        rooms = json.loads((plans / f"{lv}.rooms.json").read_text(encoding="utf-8"))
        mask = wall_mask(plans / f"{lv}.png", rooms, ppt)
        s = frame.t[lv]["s"]
        cell_pt = CELL_M / (frame.k * s)          # metres -> page points on this floor
        cells = to_cells(mask, cell_pt * ppt)
        rects = []
        for cx0, cy0, cx1, cy1 in rectangles(cells):
            # cell corners -> page points -> metres (y flips: top of the picture = larger y)
            xa, ya = frame.to_m(lv, crop["x0"] + cx0 * cell_pt, crop["y0"] + cy1 * cell_pt)
            xb, yb = frame.to_m(lv, crop["x0"] + cx1 * cell_pt, crop["y0"] + cy0 * cell_pt)
            rects.append([round(xa, 2), round(ya, 2), round(xb, 2), round(yb, 2)])
        (out_dir / f"{lv}.walls.json").write_text(json.dumps({"floor": lv, "cell": CELL_M, "rects": rects}, separators=(",", ":")), encoding="utf-8")
        print(f"floor {lv:>2}: {int(cells.sum()):>6} wall cells -> {len(rects):>5} rectangles")


if __name__ == "__main__":
    main()
