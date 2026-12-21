"""UT-RT-002..005: the route search on a small hand-made map. No database needed.

Floor 1:   1 ---10--- 2 ---10--- 3 ---20--- 4
                      |                     |
                    stairs                 lift
                      |                     |
Floor 2:              5 ---------20-------- 6 ---5--- 7 (door)

8 is a door that is not connected to anything.
"""

import json
import math
import random
from pathlib import Path as FilePath

import networkx as nx
import pytest

from app.routing.graph import GraphEdge, GraphNode, NavGraph
from app.routing.planner import (
    NoAccessibleRoute,
    RouteNotFound,
    edge_cost,
    plan_route,
    shortest_path,
)

NODES = [
    GraphNode(1, "D", 1, 0, 0, "entrance"),
    GraphNode(2, "D", 1, 10, 0, "corridor"),
    GraphNode(3, "D", 1, 20, 0, "corridor"),
    GraphNode(4, "D", 1, 40, 0, "corridor"),
    GraphNode(5, "D", 2, 10, 0, "corridor"),
    GraphNode(6, "D", 2, 30, 0, "corridor"),
    GraphNode(7, "D", 2, 35, 0, "door"),
    GraphNode(8, "D", 1, 90, 0, "door"),
]
STAIRS = GraphEdge(2, 5, 5, kind="stairs", accessible=False, floors_spanned=1)
LIFT = GraphEdge(4, 6, 3, kind="elevator", floors_spanned=1)
WALKS = [
    GraphEdge(1, 2, 10),
    GraphEdge(2, 3, 10),
    GraphEdge(3, 4, 20),
    GraphEdge(5, 6, 20),
    GraphEdge(6, 7, 5),
]


def make_graph(*edges: GraphEdge) -> NavGraph:
    g = NavGraph()
    g.build(NODES, edges)
    return g


@pytest.fixture
def graph() -> NavGraph:
    return make_graph(*WALKS, STAIRS, LIFT)


def ids(path) -> list[int]:
    return [n.id for n in path.nodes]


# UT-RT-002
def test_straight_corridor(graph):
    path = plan_route(graph, 1, 4)
    assert ids(path) == [1, 2, 3, 4]
    assert path.length_m == 40


# UT-RT-002
def test_two_floors_by_stairs(graph):
    path = plan_route(graph, 1, 7)
    assert ids(path) == [1, 2, 5, 6, 7]
    assert path.length_m == 40  # 10 + 5 + 20 + 5, the extra cost is not walked
    assert [e.kind for e in path.edges] == ["walk", "stairs", "walk", "walk"]


# UT-RT-003
def test_accessible_mode_takes_the_lift(graph):
    path = plan_route(graph, 1, 7, accessible=True)
    assert ids(path) == [1, 2, 3, 4, 6, 7]
    assert "stairs" not in [e.kind for e in path.edges]


# UT-RT-004
def test_accessible_mode_without_a_lift():
    with pytest.raises(NoAccessibleRoute) as e:
        plan_route(make_graph(*WALKS, STAIRS), 1, 7, accessible=True)
    assert ids(e.value.alternative) == [1, 2, 5, 6, 7]


# UT-RT-005
@pytest.mark.parametrize("accessible", [False, True])
def test_start_is_the_goal(graph, accessible):
    path = plan_route(graph, 3, 3, accessible)
    assert ids(path) == [3]
    assert path.edges == [] and path.length_m == 0


# UT-RT-005
@pytest.mark.parametrize("accessible", [False, True])
@pytest.mark.parametrize("goal", [8, 999])
def test_no_way_there(graph, goal, accessible):
    with pytest.raises(RouteNotFound):
        plan_route(graph, 1, goal, accessible)


def test_accessible_mode_refuses_a_non_accessible_door():
    g = NavGraph()
    g.build(
        [NODES[0], GraphNode(2, "D", 1, 10, 0, "door", accessible=False)], [GraphEdge(1, 2, 10)]
    )
    with pytest.raises(NoAccessibleRoute):
        plan_route(g, 1, 2, accessible=True)


def test_one_way_edge_is_not_used_backwards():
    g = make_graph(GraphEdge(1, 2, 10, bidirectional=False))
    assert ids(plan_route(g, 1, 2)) == [1, 2]
    with pytest.raises(RouteNotFound):
        plan_route(g, 2, 1)


def test_extra_costs():
    assert edge_cost(GraphEdge(1, 2, 7)) == 7
    assert edge_cost(GraphEdge(1, 2, 5, kind="stairs", floors_spanned=1)) == 13
    assert edge_cost(GraphEdge(1, 2, 10, kind="stairs", floors_spanned=2)) == 26
    assert edge_cost(GraphEdge(1, 2, 3, kind="elevator", floors_spanned=1)) == 13


# ---- our own A* against a well-known library (NetworkX, only used in tests) ----


def check_against_networkx(graph: NavGraph, pairs, accessible: bool, tolerance: float) -> int:
    """Our route must cost the same as the one NetworkX finds. Returns how many routes exist."""
    other = nx.DiGraph()
    other.add_nodes_from(graph.nodes)
    for a, neighbours in graph.neighbours.items():
        for b, edge in neighbours:
            ends_ok = graph.nodes[a].accessible and graph.nodes[b].accessible
            if accessible and not (edge.accessible and ends_ok):
                continue
            old = other.get_edge_data(a, b, {"cost": math.inf})["cost"]
            other.add_edge(a, b, cost=min(old, edge_cost(edge)))

    found = 0
    for start, goal in pairs:
        path = shortest_path(graph, start, goal, accessible)
        try:
            expected = nx.dijkstra_path_length(other, start, goal, weight="cost")
        except nx.NetworkXNoPath:
            assert path is None
            continue
        assert path is not None
        assert path.nodes[0].id == start and path.nodes[-1].id == goal
        assert sum(edge_cost(e) for e in path.edges) == pytest.approx(expected, abs=tolerance)
        found += 1
    return found


@pytest.mark.parametrize("accessible", [False, True])
def test_same_cost_as_networkx_on_random_maps(accessible):
    rnd = random.Random(492)
    found = 0
    for _ in range(40):
        # 10 places on 3 floors. The same place has the same x, y on every floor.
        places = [(rnd.uniform(0, 60), rnd.uniform(0, 30)) for _ in range(10)]
        nodes = [
            GraphNode(floor * 10 + i, "D", floor, x, y, "corridor")
            for floor in range(3)
            for i, (x, y) in enumerate(places)
        ]
        edges = []
        for _ in range(35):  # walks, never shorter than the straight line
            floor = rnd.randrange(3)
            a, b = (nodes[floor * 10 + i] for i in rnd.sample(range(10), 2))
            line = math.hypot(a.x - b.x, a.y - b.y)
            edges.append(GraphEdge(a.id, b.id, line * rnd.uniform(1, 2)))
        for _ in range(6):  # stairs and lifts go straight up, as in a real building
            low, high = sorted(rnd.sample(range(3), 2))
            i = rnd.randrange(10)
            kind = rnd.choice(["stairs", "elevator"])
            edges.append(
                GraphEdge(
                    low * 10 + i,
                    high * 10 + i,
                    5,
                    kind,
                    accessible=kind == "elevator",
                    floors_spanned=high - low,
                )
            )
        g = NavGraph()
        g.build(nodes, edges)
        pairs = [tuple(rnd.sample(range(30), 2)) for _ in range(20)]
        found += check_against_networkx(g, pairs, accessible, tolerance=1e-6)
    assert found > 100  # otherwise this test would prove nothing


@pytest.fixture(scope="module")
def d_block() -> tuple[NavGraph, dict[str, int]]:
    """The real D-block walking map (draft), and room code -> door node."""
    file = FilePath(__file__).parents[2] / "data" / "nav" / "D.json"
    data = json.loads(file.read_text(encoding="utf-8"))
    number = {n["id"]: i for i, n in enumerate(data["nodes"])}
    floor = {n["id"]: n["floor"] for n in data["nodes"]}
    g = NavGraph()
    g.build(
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
    return g, {n["room"]: number[n["id"]] for n in data["nodes"] if n["room"]}


def test_db014_to_db018_is_23_metres(d_block):
    graph, door = d_block
    path = plan_route(graph, door["DB014"], door["DB018"])
    assert len(path.nodes) == 5
    assert path.length_m == pytest.approx(23, abs=0.1)


@pytest.mark.parametrize("accessible", [False, True])
def test_same_cost_as_networkx_on_the_d_block(d_block, accessible):
    graph, door = d_block
    rnd = random.Random(492)
    pairs = [tuple(rnd.sample(sorted(door.values()), 2)) for _ in range(150)]
    # Lengths in the file are rounded to 1 cm, so a tiny difference is possible.
    assert check_against_networkx(graph, pairs, accessible, tolerance=0.1) == len(pairs)
