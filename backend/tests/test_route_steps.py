"""UT-RT-006: from a path to instructions, on a small hand-made map. No database needed.

Floor 1 (x to the right, y up). You leave room A, turn left into the corridor, and so on:

   A (0,11)                      F (stairs, 20,18)
   |                             |
   B (0,10) ------ C ----------- E
                 (10,10)       (20,10)

Floor 2: G (stairs, 20,18) - H (20,28) - I (corridor, 14,28) - J (door of room J, 14,27)
"""

import random
from itertools import pairwise

import pytest

from app.routing.graph import GraphEdge, GraphNode, NavGraph
from app.routing.planner import Path, plan_route, shortest_path
from app.routing.steps import build_route, turn_angle
from tests.nav_data import load_d_block

A, B, C, E, F, G, H, I, J = range(1, 10)
NODES = [
    GraphNode(A, "D", 1, 0, 11, "door"),
    GraphNode(B, "D", 1, 0, 10, "corridor"),
    GraphNode(C, "D", 1, 10, 10, "corridor"),
    GraphNode(E, "D", 1, 20, 10, "corridor"),
    GraphNode(F, "D", 1, 20, 18, "stairs"),
    GraphNode(G, "D", 2, 20, 18, "stairs"),
    GraphNode(H, "D", 2, 20, 28, "corridor"),
    GraphNode(I, "D", 2, 14, 28, "corridor"),
    GraphNode(J, "D", 2, 14, 27, "door"),
]
EDGES = [
    GraphEdge(A, B, 1),
    GraphEdge(B, C, 10),
    GraphEdge(C, E, 10),
    GraphEdge(E, F, 8),
    GraphEdge(F, G, 5, kind="stairs", accessible=False, floors_spanned=1),
    GraphEdge(G, H, 10),
    GraphEdge(H, I, 6),
    GraphEdge(I, J, 1),
]


@pytest.fixture
def graph() -> NavGraph:
    g = NavGraph()
    g.build(NODES, EDGES)
    return g


def walk_through(*points: tuple[float, float]) -> Path:
    """A path over these points on one floor."""
    nodes = [GraphNode(i, "D", 1, x, y, "corridor") for i, (x, y) in enumerate(points)]
    edges = [GraphEdge(a.id, b.id, abs(a.x - b.x) + abs(a.y - b.y)) for a, b in pairwise(nodes)]
    return Path(nodes, edges)


def texts(path: Path) -> list[str]:
    return [s.text for s in build_route(path, "X").steps]


def test_exact_steps(graph):
    route = build_route(plan_route(graph, A, J), "D201")
    assert [s.model_dump() for s in route.steps] == [
        {
            "index": 0,
            "type": "turn",
            "text": "Turn left and walk 21 m",
            "textTr": "Sola dönün ve 21 m yürüyün",
            "distanceM": 21.0,
            "floor": 1,
            "turn": "left",
            "polyline": [(0, 11), (0, 10), (10, 10), (20, 10)],
        },
        {
            "index": 1,
            "type": "turn",
            "text": "Turn left and walk 8 m",
            "textTr": "Sola dönün ve 8 m yürüyün",
            "distanceM": 8.0,
            "floor": 1,
            "turn": "left",
            "polyline": [(20, 10), (20, 18)],
        },
        {
            "index": 2,
            "type": "stairs",
            "text": "Take the stairs up 1 floor",
            "textTr": "Merdivenden 1 kat çıkın",
            "distanceM": 0.0,
            "floor": 1,
            "turn": None,
            "polyline": [(20, 18)],
        },
        {
            "index": 3,
            "type": "walk",
            "text": "Walk 10 m",
            "textTr": "10 m yürüyün",
            "distanceM": 10.0,
            "floor": 2,
            "turn": None,
            "polyline": [(20, 18), (20, 28)],
        },
        {
            "index": 4,
            "type": "turn",
            "text": "Turn left and walk 7 m",
            "textTr": "Sola dönün ve 7 m yürüyün",
            "distanceM": 7.0,
            "floor": 2,
            "turn": "left",
            "polyline": [(20, 28), (14, 28), (14, 27)],
        },
        {
            "index": 5,
            "type": "arrive",
            "text": "You have arrived at D201. It is on your left",
            "textTr": "D201 konumuna vardınız. Solunuzda",
            "distanceM": 0.0,
            "floor": 2,
            "turn": None,
            "polyline": [(14, 27)],
        },
    ]
    assert route.distanceM == 46
    assert route.etaSec == round(46 / 1.2 + 6)
    assert route.floorsInvolved == [1, 2]
    assert route.accessible is False


def test_the_way_back_goes_down_and_turns_right(graph):
    steps = build_route(plan_route(graph, J, A), "D101").steps
    assert [s.turn for s in steps] == ["right", "right", None, None, "right", None]
    assert steps[2].text == "Take the stairs down 1 floor"
    assert steps[2].textTr == "Merdivenden 1 kat inin"
    assert steps[-1].text == "You have arrived at D101. It is on your right"


def test_lift_over_three_floors_is_one_step():
    nodes = [GraphNode(i, "D", i - 1, 5, 5, "elevator") for i in range(4)]
    edges = [GraphEdge(i, i + 1, 3, kind="elevator", floors_spanned=1) for i in range(3)]
    route = build_route(Path(nodes, edges), "D201", accessible=True)
    assert [s.type for s in route.steps] == ["elevator", "arrive"]
    assert route.steps[0].text == "Take the lift up to floor 2"
    assert route.steps[0].textTr == "Asansörle 2. kata çıkın"
    assert route.etaSec == 30
    assert route.floorsInvolved == [-1, 0, 1, 2]


def test_start_is_the_goal(graph):
    route = build_route(plan_route(graph, C, C), "D101")
    assert [s.text for s in route.steps] == ["You have arrived at D101"]
    assert route.distanceM == 0 and route.etaSec == 0


def test_a_small_bend_is_not_a_turn():
    assert texts(walk_through((0, 0), (10, 0), (20, 3)))[0] == "Walk 23 m"


def test_a_small_jump_sideways_is_not_two_turns():
    assert texts(walk_through((0, 0), (10, 0), (10, 1), (20, 1)))[0] == "Walk 21 m"


def test_turn_around():
    assert texts(walk_through((0, 0), (10, 0), (5, 0)))[1] == "Turn around and walk 5 m"


def test_slower_in_accessible_mode():
    path = walk_through((0, 0), (90, 0))
    assert build_route(path, "X").etaSec == 75
    assert build_route(path, "X", accessible=True).etaSec == 100


@pytest.mark.parametrize(
    ("old", "new", "expected"), [(0, 90, 90), (0, -90, -90), (170, -170, 20), (-170, 170, -20)]
)
def test_turn_angle(old, new, expected):
    assert turn_angle(old, new) == expected


# ---- the real D block ----


@pytest.fixture(scope="module")
def d_block() -> tuple[NavGraph, dict[str, int]]:
    return load_d_block()


def test_db014_to_db018(d_block):
    graph, door = d_block
    route = build_route(plan_route(graph, door["DB014"], door["DB018"]), "DB018")
    assert [s.textTr for s in route.steps] == [
        "Sola dönün ve 23 m yürüyün",
        "DB018 konumuna vardınız. Solunuzda",
    ]


@pytest.mark.parametrize("accessible", [False, True])
def test_every_route_fits_together(d_block, accessible):
    graph, door = d_block
    rnd = random.Random(492)
    for _ in range(500):
        start, goal = rnd.sample(sorted(door.values()), 2)
        path = shortest_path(graph, start, goal, accessible)
        assert path is not None
        route = build_route(path, "X", accessible)

        assert [s.index for s in route.steps] == list(range(len(route.steps)))
        assert route.steps[-1].type == "arrive"
        # Nothing got lost: every walked node is still on the line, in the same order.
        drawn = [(s.floor, *p) for s in route.steps for p in s.polyline]
        for node in path.nodes:
            if node.kind not in ("stairs", "elevator"):
                assert (node.floor, node.x, node.y) in drawn
        walked = sum(e.weight_m for e in path.edges if e.kind not in ("stairs", "elevator"))
        assert route.distanceM == pytest.approx(walked, abs=0.06)
        # Two walks next to each other are both long enough to be worth an instruction.
        for a, b in pairwise(route.steps):
            if {a.type, b.type} <= {"walk", "turn"}:
                assert a.distanceM >= 2 and b.distanceM >= 2
