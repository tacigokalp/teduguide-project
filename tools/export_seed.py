"""Export the real D-block data in the backend's seed format (for A-16).

Reads   frontend/src/data/campus.D.json   rooms in metres (tools/build_web_data.py)
        data/nav/D.json                   walking graph   (tools/refine_graph.py)
        data/seeds/people.sample.json     people from the 491 prototype
Writes  data/seed/d_block.json            same shape as data/seed/fake_d_block.json

Load it into the database (from the backend folder, venv on):
    python ../tools/build_seed.py --file ../data/seed/d_block.json

Coordinates are the same metres the app's floor map uses, so a room from the API lands on the
right spot of the picture.
"""
from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CAMPUS = ROOT / "frontend" / "src" / "data" / "campus.D.json"
GRAPH = ROOT / "data" / "nav" / "D.json"
PEOPLE = ROOT / "data" / "seeds" / "people.sample.json"
OUT = ROOT / "data" / "seed" / "d_block.json"

# The database allows only these location types (backend/app/db/models.py CHECK constraint).
DB_TYPES = {"classroom", "lab", "amphi", "studio", "meeting", "office", "facility", "wc"}
TYPE_MAP = {"amphitheatre": "amphi"}  # everything else not in DB_TYPES -> facility + subtype
NODE_KIND = {"stairs": "stair"}       # the database spells it "stair"
FLOOR_LABELS = {-2: "Floor -2", -1: "Floor -1", 0: "Ground floor", 1: "First floor",
                2: "Second floor", 3: "Third floor", 4: "Fourth floor"}


def db_type(t: str) -> tuple[str, str | None]:
    t = TYPE_MAP.get(t, t)
    return (t, None) if t in DB_TYPES else ("facility", t)


def main() -> None:
    campus = json.loads(CAMPUS.read_text(encoding="utf-8"))
    graph = json.loads(GRAPH.read_text(encoding="utf-8"))
    people_src = json.loads(PEOPLE.read_text(encoding="utf-8"))["people"]
    nodes_by_id = {n["id"]: n for n in graph["nodes"]}

    floors = []
    for f in sorted(campus["floors"], key=lambda f: f["floor"]):
        (y0, x0), (y1, x1) = f["bounds"]
        floors.append({"level": f["floor"], "label": FLOOR_LABELS.get(f["floor"], f["label"]),
                       "svg_url": f["imageUrl"], "width_m": round(x1 - x0, 2), "height_m": round(y1 - y0, 2)})

    nodes = [{"ref": n["id"], "level": n["floor"], "kind": NODE_KIND.get(n["kind"], n["kind"]),
              "x": n["x"], "y": n["y"], "accessible": bool(n["accessible"])} for n in graph["nodes"]]
    edges = []
    for e in graph["edges"]:
        a, b = nodes_by_id[e["from"]], nodes_by_id[e["to"]]
        edges.append({"a": e["from"], "b": e["to"], "kind": e["kind"], "weight_m": e["weightM"],
                      "accessible": bool(e["accessible"]), "floors_spanned": abs(a["floor"] - b["floor"])})

    door_of = {n["room"]: n for n in graph["nodes"] if n["kind"] == "door" and n.get("room")}
    locations = []
    for loc in campus["locations"]:
        t, sub = db_type(loc["type"])
        door = door_of.get(loc["code"])
        locations.append({
            "code": loc["code"], "level": loc["floor"], "name": loc["name"], "name_tr": loc["nameTr"],
            "type": t, "subtype": sub, "x": loc["x"], "y": loc["y"],
            "door": door["id"] if door else None,
            # unknown until the S-09 campus check: take the door's step-free flag from the graph
            "accessible": bool(door["accessible"]) if door else False,
        })

    codes = {l["code"] for l in locations}
    people, skipped = [], []
    for p in people_src:
        if p.get("building") != "D" or p.get("room") not in codes:
            skipped.append(f"{p['name']} ({p.get('room')})")
            continue
        people.append({"full_name": p["name"], "title": p.get("title"), "role": p.get("role"),
                       "department": p.get("department"), "faculty": p.get("faculty"),
                       "email": None, "office": p["room"]})

    data = {
        "_note": "REAL D-block data from Area B (tools/export_seed.py): rooms from the official PDFs, walking "
                 "graph from tools/refine_graph.py, scale measured on campus. Graph is still a draft until the "
                 "S-09 campus check; people are the 491 prototype sample (unverified).",
        "building": {"code": "D", "name": "D Block", "name_tr": "D Blok", "heading_offset_deg": 0.0},
        "floors": floors, "nodes": nodes, "edges": edges, "locations": locations, "people": people,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"{OUT.relative_to(ROOT)}: {len(floors)} floors, {len(nodes)} nodes, {len(edges)} edges, "
          f"{len(locations)} locations, {len(people)} people")
    for s in skipped:
        print(f"  skipped person, room not on the D-block plans: {s}")


if __name__ == "__main__":
    main()
