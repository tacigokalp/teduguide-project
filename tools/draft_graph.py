"""DRAFT walking graph for D block, floors 0-3 (head start for Backlog B-11).

The corridor lines below were read off the floor pictures with a metre grid. Every room door is
placed on the nearest corridor, stairs/lifts link the floors. This is NOT the final graph:
open it in the graph editor (/author/graph), move the door nodes to the real doors, and fix
the 'accessible' flags after the S-09 campus check. Floors -2, -1 and 4 are not drafted.

Reads   frontend/src/data/campus.D.json  (room positions in metres, from build_web_data.py)
Writes  data/nav/D.json and frontend/src/data/nav.D.json

Usage:  python tools/draft_graph.py
"""
from __future__ import annotations

import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

# Per floor: west corridor y, gallery y, gallery east end x (metres, read from the plans).
LAYOUT = {
    0: {"west_y": 21.9, "gallery_y": 9.0, "east_x": 108.0, "entrance": (47.0, 4.0)},
    1: {"west_y": 22.0, "gallery_y": 9.2, "east_x": 108.0},
    2: {"west_y": 22.0, "gallery_y": 9.2, "east_x": 108.0},
    3: {"west_y": 22.1, "gallery_y": 17.0, "east_x": 97.0},
}
WEST_X = (8.0, 47.0)
LOBBY_X = 47.0
WEST_STAIR = (11.8, 17.7)
MID_STAIR = (65.3, 23.0)
MID_STAIR_DOOR = (64.0, 18.5)
LIFT = (47.0, 22.8)
DOOR_OFFSET = 1.2


def seg_project(p, a, b):
    ax, ay = a
    bx, by = b
    dx, dy = bx - ax, by - ay
    L2 = dx * dx + dy * dy
    t = 0.0 if L2 == 0 else max(0.0, min(1.0, ((p[0] - ax) * dx + (p[1] - ay) * dy) / L2))
    q = (ax + t * dx, ay + t * dy)
    return q, math.dist(p, q)


def main() -> None:
    campus = json.loads((ROOT / "frontend/src/data/campus.D.json").read_text(encoding="utf-8"))
    nodes: list[dict] = []
    edges: list[dict] = []

    def add_node(floor, x, y, kind, accessible=True, room=None, ref=None):
        nid = f"D{floor}-{kind[:3]}-{len(nodes)}"
        nodes.append({"id": nid, "floor": floor, "x": round(x, 2), "y": round(y, 2), "kind": kind,
                      "accessible": accessible, "room": room, "refCode": ref})
        return nid

    def add_edge(a, b, kind="walk", accessible=True, weight=None):
        na = next(n for n in nodes if n["id"] == a)
        nb = next(n for n in nodes if n["id"] == b)
        w = weight if weight is not None else math.dist((na["x"], na["y"]), (nb["x"], nb["y"]))
        edges.append({"from": a, "to": b, "kind": kind, "weightM": round(w, 2), "accessible": accessible})

    shafts: dict[str, dict[int, str]] = {"W-STAIR": {}, "M-STAIR": {}, "LIFT": {}}

    for floor, lay in LAYOUT.items():
        wy, gy = lay["west_y"], lay["gallery_y"]
        segments = {
            "west": ((WEST_X[0], wy), (WEST_X[1], wy)),
            "lobby": ((LOBBY_X, wy), (LOBBY_X, gy)),
            "gallery": ((LOBBY_X, gy), (lay["east_x"], gy)),
        }
        # points on each corridor line: (position along line, x, y, attach-callback)
        on_line: dict[str, list[tuple[float, float, float, str | None]]] = {k: [] for k in segments}

        def attach(seg, x, y, node_id):
            a = segments[seg][0]
            on_line[seg].append((math.dist(a, (x, y)), x, y, node_id))

        # rooms -> door node -> nearest corridor point
        for loc in campus["locations"]:
            if loc["floor"] != floor:
                continue
            p = (loc["x"], loc["y"])
            best = min(((seg, *seg_project(p, *ab)) for seg, ab in segments.items()), key=lambda r: r[2])
            seg, q, d = best
            if d > DOOR_OFFSET:
                ux, uy = (p[0] - q[0]) / d, (p[1] - q[1]) / d
                door = (q[0] + ux * DOOR_OFFSET, q[1] + uy * DOOR_OFFSET)
            else:
                door = p
            door_id = add_node(floor, *door, "door", room=loc["code"])
            attach(seg, q[0], q[1], door_id)

        # stairs, lift, entrance
        ws = add_node(floor, *WEST_STAIR, "stairs", accessible=False, ref=f"D-{floor}-W-STAIR")
        attach("west", WEST_STAIR[0], wy, ws)
        shafts["W-STAIR"][floor] = ws
        ms = add_node(floor, *MID_STAIR, "stairs", accessible=False, ref=f"D-{floor}-M-STAIR")
        msd = add_node(floor, *MID_STAIR_DOOR, "corridor")
        add_edge(ms, msd)
        attach("gallery", MID_STAIR_DOOR[0], gy, msd)
        shafts["M-STAIR"][floor] = ms
        lift = add_node(floor, *LIFT, "elevator", ref=f"D-{floor}-LIFT")
        attach("west", LIFT[0], wy, lift)
        shafts["LIFT"][floor] = lift
        if "entrance" in lay:
            ent = add_node(floor, *lay["entrance"], "entrance", ref=f"D-{floor}-ENTRANCE")
            attach("lobby", LOBBY_X, gy, ent)

        # corridor nodes along each line (one per attached point + both ends), chained in order
        corridor_at: dict[tuple[float, float], str] = {}  # one corridor node per spot (shared by lines)
        for seg, (a, b) in segments.items():
            pts = sorted(on_line[seg] + [(0.0, *a, None), (math.dist(a, b), *b, None)], key=lambda t: t[0])
            prev = None
            for _along, x, y, other in pts:
                key = (round(x * 2) / 2, round(y * 2) / 2)  # merge points closer than ~0.5 m
                cid = corridor_at.get(key)
                if cid is None:
                    cid = corridor_at[key] = add_node(floor, x, y, "corridor")
                if other:
                    if other != cid:
                        add_edge(other, cid)
                if prev and prev != cid:
                    add_edge(prev, cid)
                prev = cid

    # vertical links between consecutive floors
    for shaft, per_floor in shafts.items():
        fl = sorted(per_floor)
        for f1, f2 in zip(fl, fl[1:]):
            if shaft == "LIFT":
                add_edge(per_floor[f1], per_floor[f2], "elevator", True, weight=3.0)
            else:
                add_edge(per_floor[f1], per_floor[f2], "stairs", False, weight=5.0)

    # remove duplicate edges
    seen, uniq = set(), []
    for e in edges:
        k = tuple(sorted((e["from"], e["to"])))
        if k not in seen:
            seen.add(k)
            uniq.append(e)

    graph = {"block": "D", "version": 1, "draft": True,
             "_note": "DRAFT from tools/draft_graph.py: corridors read off the plans, doors placed on the "
                      "nearest corridor. Check every door and accessible flag in /author/graph and on campus.",
             "nodes": nodes, "edges": uniq}
    for out in (ROOT / "data/nav/D.json", ROOT / "frontend/src/data/nav.D.json"):
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(graph, indent=1, ensure_ascii=False), encoding="utf-8")
    print(f"draft graph: {len(nodes)} nodes, {len(uniq)} edges, floors {sorted(LAYOUT)} -> data/nav/D.json")


if __name__ == "__main__":
    main()
