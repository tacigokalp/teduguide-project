"""Find the best way between two nodes of the walking map, with A* (A-11).

Same rules as frontend/src/nav/graph.ts:
  cost of a line = its metres; stairs +8 per floor; lift +10
  step-free mode: stairs and other non-accessible places are not allowed

A* in one sentence: always continue from the place where
"cost so far" + "straight-line guess of what is left" is the smallest.
"""

import math
from dataclasses import dataclass

from app.routing.graph import GraphEdge, GraphNode, NavGraph

STAIRS_COST_PER_FLOOR = 8.0  # stairs are tiring
ELEVATOR_COST = 10.0  # waiting for the lift


@dataclass
class Path:
    nodes: list[GraphNode]  # start ... goal
    edges: list[GraphEdge]  # edges[i] goes from nodes[i] to nodes[i + 1]

    @property
    def length_m(self) -> float:
        """Metres to walk, without the extra cost of stairs and lifts."""
        return sum(edge.weight_m for edge in self.edges)


class RouteNotFound(Exception):
    """There is no way between the two places."""


class NoAccessibleRoute(Exception):
    """There is a way, but not a step-free one. `alternative` is the normal route."""

    def __init__(self, alternative: Path) -> None:
        super().__init__("There is no step-free route to this place.")
        self.alternative = alternative


def edge_cost(edge: GraphEdge) -> float:
    cost = edge.weight_m
    if edge.kind == "stairs":
        cost += STAIRS_COST_PER_FLOOR * max(1, edge.floors_spanned)
    if edge.kind == "elevator":
        cost += ELEVATOR_COST
    return cost


def guess_left(node: GraphNode, goal: GraphNode) -> float:
    """The heuristic: the straight line to the goal. It must never be more than the real way.

    On another floor or in another building x and y do not match, so we say 0 ("no idea").
    This is safe because stairs and lifts go straight up. A map where stairs jump far sideways
    (floors badly aligned) could give a route that is not the cheapest.
    """
    if node.building != goal.building or node.floor != goal.floor:
        return 0.0
    return math.hypot(node.x - goal.x, node.y - goal.y)


def shortest_path(
    graph: NavGraph, start_id: int, goal_id: int, accessible: bool = False
) -> Path | None:
    """The cheapest way from start to goal, or None if there is no way."""
    if start_id not in graph.nodes or goal_id not in graph.nodes:
        return None
    start = graph.nodes[start_id]
    goal = graph.nodes[goal_id]
    if accessible and not (start.accessible and goal.accessible):
        return None

    cost_so_far = {start_id: 0.0}  # the cheapest known cost to reach each node
    total_guess = {start_id: guess_left(start, goal)}  # cost so far + what is left
    came_from: dict[int, tuple[int, GraphEdge]] = {}  # the step that brought us there
    to_visit = {start_id}

    while to_visit:
        current = min(to_visit, key=lambda node_id: total_guess[node_id])
        if current == goal_id:
            return _walk_back(graph, came_from, goal_id)
        to_visit.remove(current)

        for next_id, edge in graph.neighbours[current]:
            next_node = graph.nodes[next_id]
            if accessible and not (edge.accessible and next_node.accessible):
                continue
            new_cost = cost_so_far[current] + edge_cost(edge)
            if new_cost < cost_so_far.get(next_id, math.inf):
                # We found a cheaper way to next_id: remember it.
                cost_so_far[next_id] = new_cost
                total_guess[next_id] = new_cost + guess_left(next_node, goal)
                came_from[next_id] = (current, edge)
                to_visit.add(next_id)

    return None


def _walk_back(graph: NavGraph, came_from: dict[int, tuple[int, GraphEdge]], goal_id: int) -> Path:
    """Follow came_from from the goal back to the start, then turn the list around."""
    nodes = [graph.nodes[goal_id]]
    edges = []
    current = goal_id
    while current in came_from:
        current, edge = came_from[current]
        nodes.append(graph.nodes[current])
        edges.append(edge)
    nodes.reverse()
    edges.reverse()
    return Path(nodes, edges)


def plan_route(graph: NavGraph, start_id: int, goal_id: int, accessible: bool = False) -> Path:
    """Like shortest_path, but says WHY there is no route."""
    path = shortest_path(graph, start_id, goal_id, accessible)
    if path is not None:
        return path
    if accessible:
        # Never give stairs silently: tell the user, and offer the normal route.
        normal = shortest_path(graph, start_id, goal_id, accessible=False)
        if normal is not None:
            raise NoAccessibleRoute(normal)
    raise RouteNotFound("No route found.")
