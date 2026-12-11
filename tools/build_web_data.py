"""Turn the extracted floor data into what the web app (and Area A's seed) needs.

Reads   data/floorplans/<block>/<level>.{meta,rooms}.json, calibration.json, data/seeds/people.sample.json
Writes  frontend/public/floorplans/<block>/<level>.webp   (floor pictures served by the web app)
        frontend/src/data/campus.<block>.json              (floors with bounds in metres, locations, people)

Coordinates follow the API contract (Project.md §10.4): metres per floor, origin bottom-left, y UP.
    page point (px, py) on floor f
      -> reference point  (s_f*px + tx_f, s_f*py + ty_f)        floor transform from calibration.json
      -> metres           x = (rx - X0) * k,  y = (Y0 - ry) * k   k = metersPerPt, (X0, Y0) = common origin
Until the S-04 campus measurement, k and the transforms are estimates (see calibration.json).

Usage:  python tools/build_web_data.py --block D
"""
from __future__ import annotations

import argparse
import json
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

FLOOR_LABELS = {-2: "-2", -1: "-1", 0: "G", 1: "1", 2: "2", 3: "3", 4: "4", 5: "R"}

# Codes for rooms without a printed code, so every location can be searched and linked.
TYPE_EN = {"wc": "WC", "kitchenette": "Kitchenette", "technical": "Technical room", "storage": "Storage"}


def load(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--block", default="D")
    args = ap.parse_args()
    b = args.block

    src = ROOT / "data" / "floorplans" / b
    cal = load(src / "calibration.json")
    k = cal["metersPerPt"]
    levels = sorted(int(p.name.split(".")[0]) for p in src.glob("*.meta.json"))

    def to_ref(level: int, px: float, py: float) -> tuple[float, float]:
        t = cal["floors"][str(level)]
        return t["s"] * px + t["tx"], t["s"] * py + t["ty"]

    # Common origin: left-most x and lowest (largest page y) point over all floor pictures.
    corners = []
    for lv in levels:
        c = load(src / f"{lv}.meta.json")["crop_pt"]
        corners += [to_ref(lv, c["x0"], c["y0"]), to_ref(lv, c["x1"], c["y1"])]
    X0 = min(x for x, _ in corners)
    Y0 = max(y for _, y in corners)

    def to_m(level: int, px: float, py: float) -> tuple[float, float]:
        rx, ry = to_ref(level, px, py)
        return round((rx - X0) * k, 2), round((Y0 - ry) * k, 2)

    out_img = ROOT / "frontend" / "public" / "floorplans" / b
    out_img.mkdir(parents=True, exist_ok=True)

    floors, locations = [], []
    next_id = 1
    for lv in levels:
        meta = load(src / f"{lv}.meta.json")
        c = meta["crop_pt"]
        x0, y_top = to_m(lv, c["x0"], c["y0"])
        x1, y_bottom = to_m(lv, c["x1"], c["y1"])
        shutil.copyfile(src / f"{lv}.webp", out_img / f"{lv}.webp")
        floors.append({
            "floor": lv,
            "label": FLOOR_LABELS.get(lv, str(lv)),
            "imageUrl": f"/floorplans/{b}/{lv}.webp",
            # Leaflet CRS.Simple bounds: [[y_min, x_min], [y_max, x_max]] in metres
            "bounds": [[y_bottom, x0], [y_top, x1]],
            "aligned": cal["floors"][str(lv)]["aligned"],
        })
        for r in load(src / f"{lv}.rooms.json"):
            anchors = [to_m(lv, ax + c["x0"], ay + c["y0"]) for ax, ay in r["anchors"]]
            code = r["code"] or f"{b}{lv}-{r['n']}"  # e.g. "D2-10" for the man WC on floor 2
            locations.append({
                "locationId": next_id,
                "code": code,
                "hasOfficialCode": r["code"] is not None,
                "marker": r["n"],
                "name": r["name_en"] or r["name_tr"],
                "nameTr": r["name_tr"] or r["name_en"],
                "type": r["type"],
                "building": b,
                "floor": lv,
                "x": anchors[0][0],
                "y": anchors[0][1],
                "anchors": [list(a) for a in anchors],
                "accessible": None,  # unknown until the S-09 campus check
            })
            next_id += 1

    people_file = ROOT / "data" / "seeds" / "people.sample.json"
    people = []
    if people_file.exists():
        by_code = {loc["code"]: loc for loc in locations}
        for i, p in enumerate(load(people_file)["people"], start=1):
            if p.get("building") != b:
                continue
            loc = by_code.get(p.get("room"))
            people.append({
                "personId": i,
                "name": p["name"],
                "title": p.get("title"),
                "role": p.get("role"),
                "department": p.get("department"),
                "room": p.get("room"),
                "locationId": loc["locationId"] if loc else None,
            })

    data = {
        "_generated_by": "tools/build_web_data.py",
        "_status": cal["_status"],
        "building": {"code": b, "name": f"{b} Block"},
        "metersPerPt": k,
        "floors": floors,
        "locations": locations,
        "people": people,
    }
    out = ROOT / "frontend" / "src" / "data" / f"campus.{b}.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(data, indent=1, ensure_ascii=False), encoding="utf-8")

    missing = [p for p in people if p["locationId"] is None]
    print(f"{len(floors)} floors, {len(locations)} locations, {len(people)} people -> {out.relative_to(ROOT)}")
    for p in missing:
        print(f"  person without a matching room: {p['name']} ({p['room']})")


if __name__ == "__main__":
    main()
