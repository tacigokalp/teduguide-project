"""graph_check: is the walking graph usable? (UT-DATA-001, Backlog B-11 / A-16)

Checks for data/nav/<block>.json against the room list:
  * every node of an edge exists, no zero-length walk edges
  * every room on a drafted floor has a door node
  * every room door can reach every other room door (one connected graph)
  * every floor has a way up/down (stairs or lift)
  * step-free: which rooms cannot be reached without stairs
  * a test route exists (default D032 -> D232)

Usage:  python tools/graph_check.py --block D [--route D032 D232]
Exit code 0 = OK, 1 = problems found.
"""
from __future__ import annotations

import argparse
import heapq
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def load_graph(block: str) -> dict:
    return json.loads((ROOT / "data" / "nav" / f"{block}.json").read_text(encoding="utf-8"))


def adjacency(g: dict, accessible: bool = False) -> dict[str, list[tuple[str, float]]]:
    nodes = {n["id"]: n for n in g["nodes"]}
    adj: dict[str, list[tuple[str, float]]] = {nid: [] for nid in nodes}
    for e in g["edges"]:
        if e["from"] not in nodes or e["to"] not in nodes:
            continue
        if accessible and not (e["accessible"] and nodes[e["from"]]["accessible"] and nodes[e["to"]]["accessible"]):
            continue
        cost = e["weightM"] + (8 if e["kind"] == "stairs" else 10 if e["kind"] == "elevator" else 0)
        adj[e["from"]].append((e["to"], cost))
        adj[e["to"]].append((e["from"], cost))
    return adj


def dijkstra(adj, start: str, goal: str) -> tuple[float, list[str]] | None:
    pq = [(0.0, start, [start])]
    seen = set()
    while pq:
        d, u, path = heapq.heappop(pq)
        if u == goal:
            return d, path
        if u in seen:
            continue
        seen.add(u)
        for v, w in adj[u]:
            if v not in seen:
                heapq.heappush(pq, (d + w, v, path + [v]))
    return None


def reachable(adj, start: str) -> set[str]:
    seen, stack = {start}, [start]
    while stack:
        u = stack.pop()
        for v, _ in adj[u]:
            if v not in seen:
                seen.add(v)
                stack.append(v)
    return seen


def check(g: dict, rooms_by_floor: dict[int, list[str]], route: tuple[str, str] | None) -> list[str]:
    problems: list[str] = []
    nodes = {n["id"]: n for n in g["nodes"]}
    for e in g["edges"]:
        if e["from"] not in nodes or e["to"] not in nodes:
            problems.append(f"edge {e['from']} -> {e['to']} points to a missing node")
        elif e["kind"] == "walk" and e["weightM"] <= 0:
            problems.append(f"walk edge {e['from']} -> {e['to']} has length {e['weightM']}")

    graph_floors = sorted({n["floor"] for n in g["nodes"]})
    doors = {n["room"]: n["id"] for n in g["nodes"] if n["kind"] == "door" and n.get("room")}
    for f in graph_floors:
        for code in rooms_by_floor.get(f, []):
            if code not in doors:
                problems.append(f"floor {f}: room {code} has no door node")
        if len(graph_floors) > 1 and not any(n["floor"] == f and n["kind"] in ("stairs", "elevator") for n in g["nodes"]):
            problems.append(f"floor {f}: no stairs or lift")

    adj = adjacency(g)
    if doors:
        first = next(iter(doors.values()))
        reach = reachable(adj, first)
        for code, nid in doors.items():
            if nid not in reach:
                problems.append(f"room {code} cannot be reached from the rest of the graph")

    adj_acc = adjacency(g, accessible=True)
    lift_floor_nodes = [n["id"] for n in g["nodes"] if n["kind"] == "elevator"]
    if lift_floor_nodes:
        acc_reach = reachable(adj_acc, lift_floor_nodes[0])
        no_step_free = sorted(code for code, nid in doors.items() if nid not in acc_reach)
        if no_step_free:
            print(f"  note: {len(no_step_free)} rooms have no step-free route: {', '.join(no_step_free[:10])}"
                  f"{' ...' if len(no_step_free) > 10 else ''}")

    if route:
        a, b = route
        if a not in doors or b not in doors:
            problems.append(f"test route {a} -> {b}: room missing from graph")
        else:
            r = dijkstra(adj, doors[a], doors[b])
            if r is None:
                problems.append(f"test route {a} -> {b}: no route")
            else:
                floors = []
                for nid in r[1]:
                    if not floors or floors[-1] != nodes[nid]["floor"]:
                        floors.append(nodes[nid]["floor"])
                print(f"  route {a} -> {b}: cost {r[0]:.0f}, {len(r[1])} nodes, floors {floors}")
    return problems


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--block", default="D")
    ap.add_argument("--route", nargs=2, default=["D032", "D232"])
    args = ap.parse_args()
    g = load_graph(args.block)
    rooms_by_floor: dict[int, list[str]] = {}
    campus = ROOT / "frontend" / "src" / "data" / f"campus.{args.block}.json"
    for loc in json.loads(campus.read_text(encoding="utf-8"))["locations"]:
        rooms_by_floor.setdefault(loc["floor"], []).append(loc["code"])
    print(f"graph {args.block}: {len(g['nodes'])} nodes, {len(g['edges'])} edges"
          f"{' (DRAFT)' if g.get('draft') else ''}, floors {sorted({n['floor'] for n in g['nodes']})}")
    problems = check(g, rooms_by_floor, tuple(args.route))
    for p in problems:
        print("  PROBLEM:", p)
    print("graph_check: OK" if not problems else f"graph_check: {len(problems)} problem(s)")
    sys.exit(1 if problems else 0)


if __name__ == "__main__":
    main()
