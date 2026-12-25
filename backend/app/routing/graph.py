"""NavGraph: the walking map in memory (A-10).

A node is a place where you can stand: a door, a corridor point, stairs, a lift.
An edge is a line you can walk between two nodes, with its length in metres.

Same idea as frontend/src/nav/graph.ts, written by hand so that every step is visible.
"""

import math
from collections.abc import Iterable
from dataclasses import dataclass


@dataclass
class GraphNode:
    id: int
    building: str
    floor: int
    x: float
    y: float
    kind: str
    accessible: bool = True
    restricted: bool = False


@dataclass
class GraphEdge:
    from_node: int
    to_node: int
    weight_m: float
    kind: str = "walk"
    accessible: bool = True
    restricted: bool = False
    bidirectional: bool = True
    floors_spanned: int = 0


class PositionOffGraph(Exception):
    """The position is too far from every known node."""


class NavGraph:
    def __init__(self) -> None:
        # node id -> the node
        self.nodes: dict[int, GraphNode] = {}
        # node id -> where you can go from there: (next node id, the edge you walk on)
        self.neighbours: dict[int, list[tuple[int, GraphEdge]]] = {}

    def build(self, nodes: Iterable[GraphNode], edges: Iterable[GraphEdge]) -> None:
        """Replace the whole map. Restricted nodes and edges are left out, so no route uses them."""
        new_nodes: dict[int, GraphNode] = {}
        new_neighbours: dict[int, list[tuple[int, GraphEdge]]] = {}

        for node in nodes:
            if node.restricted:
                continue
            new_nodes[node.id] = node
            new_neighbours[node.id] = []

        for edge in edges:
            if edge.restricted:
                continue
            if edge.from_node not in new_nodes or edge.to_node not in new_nodes:
                continue  # one end is restricted or missing
            new_neighbours[edge.from_node].append((edge.to_node, edge))
            if edge.bidirectional:
                new_neighbours[edge.to_node].append((edge.from_node, edge))

        # Swapped at the end, so nobody sees a half-built map.
        self.nodes = new_nodes
        self.neighbours = new_neighbours

    def nearest_node(
        self,
        building: str,
        floor: int,
        x: float,
        y: float,
        max_dist: float = 10.0,
        accessible: bool = False,
    ) -> GraphNode:
        """The closest node on that floor. Raises PositionOffGraph if it is beyond max_dist metres.

        The building is needed because every building has its own x, y origin.
        With accessible=True, nodes that are not step-free (stairs) are skipped.
        """
        best = None
        best_distance = math.inf

        for node in self.nodes.values():
            if node.building != building or node.floor != floor:
                continue
            if accessible and not node.accessible:
                continue
            distance = math.hypot(node.x - x, node.y - y)  # straight line, in metres
            if distance < best_distance:
                best = node
                best_distance = distance

        if best is None or best_distance > max_dist:
            # No coordinates in the message: positions must never reach a log.
            raise PositionOffGraph(f"No node within {max_dist:g} m on this floor.")
        return best
