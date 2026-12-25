"""The real D-block walking map (still a draft) for the route tests, read from data/nav/D.json."""

import json
from pathlib import Path

from app.routing.graph import GraphEdge, GraphNode, NavGraph

FILE = Path(__file__).parents[2] / "data" / "nav" / "D.json"


def load_d_block() -> tuple[NavGraph, dict[str, int]]:
    """The map, and room code -> its door node."""
    data = json.loads(FILE.read_text(encoding="utf-8"))
    number = {n["id"]: i for i, n in enumerate(data["nodes"])}
    floor = {n["id"]: n["floor"] for n in data["nodes"]}
    graph = NavGraph()
    graph.build(
        [
            GraphNode(number[n["id"]], "D", n["floor"], n["x"], n["y"], n["kind"], n["accessible"])
            for n in data["nodes"]
        ],
        [
            GraphEdge(
                number[e["from"]],
                number[e["to"]],
                e["weightM"],
                e["kind"],
                e["accessible"],
                floors_spanned=abs(floor[e["from"]] - floor[e["to"]]),
            )
            for e in data["edges"]
        ],
    )
    return graph, {n["room"]: number[n["id"]] for n in data["nodes"] if n["room"]}
