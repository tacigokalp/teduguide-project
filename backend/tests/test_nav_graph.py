"""UT-RT-001: NavGraph and nearest_node on a small hand-made map. No database needed.

Floor 1 of building D:                  Floor 2:

    2 (door)    4 (door)
    |           |
    1 --------- 3 --------- 5 (stairs) ~~~~ 6 (stairs)
   x=0         x=10        x=20            x=20
"""

import pytest

from app.routing.graph import GraphEdge, GraphNode, NavGraph, PositionOffGraph

NODES = [
    GraphNode(1, "D", 1, 0, 0, "corridor"),
    GraphNode(2, "D", 1, 0, 3, "door"),
    GraphNode(3, "D", 1, 10, 0, "corridor"),
    GraphNode(4, "D", 1, 10, 3, "door"),
    GraphNode(5, "D", 1, 20, 0, "stairs"),
    GraphNode(6, "D", 2, 20, 0, "stairs"),
]
EDGES = [
    GraphEdge(1, 2, 3),
    GraphEdge(1, 3, 10),
    GraphEdge(3, 4, 3),
    GraphEdge(3, 5, 10),
    GraphEdge(5, 6, 5, kind="stairs", accessible=False, floors_spanned=1),
]


@pytest.fixture
def graph() -> NavGraph:
    g = NavGraph()
    g.build(NODES, EDGES)
    return g


@pytest.mark.parametrize(
    ("floor", "x", "y", "expected"),
    [
        (1, 0, 0, 1),  # exactly on a node
        (1, 9, 0.5, 3),  # in the corridor, near the middle
        (1, 9, 2.5, 4),  # near the second door
        (2, 19, 1, 6),  # same place as node 5, but one floor up
    ],
)
def test_nearest_node(graph, floor, x, y, expected):
    assert graph.nearest_node("D", floor, x, y).id == expected


def test_ten_metres_is_still_ok_but_more_is_an_error(graph):
    assert graph.nearest_node("D", 1, 30, 0).id == 5
    with pytest.raises(PositionOffGraph):
        graph.nearest_node("D", 1, 30.1, 0)


@pytest.mark.parametrize(("building", "floor"), [("D", 7), ("A", 1)])
def test_unknown_floor_or_building_is_an_error(graph, building, floor):
    with pytest.raises(PositionOffGraph):
        graph.nearest_node(building, floor, 0, 0)


def test_empty_map_is_an_error():
    with pytest.raises(PositionOffGraph):
        NavGraph().nearest_node("D", 1, 0, 0)


def test_the_error_does_not_contain_the_position(graph):
    with pytest.raises(PositionOffGraph) as e:
        graph.nearest_node("D", 1, 123.45, 678.9)
    assert "123" not in str(e.value) and "678" not in str(e.value)


def next_ids(graph: NavGraph, node_id: int) -> list[int]:
    return [next_id for next_id, _ in graph.neighbours[node_id]]


def test_neighbours_go_both_ways(graph):
    assert next_ids(graph, 3) == [1, 4, 5]
    assert 3 in next_ids(graph, 1)


def test_a_neighbour_keeps_its_edge(graph):
    assert graph.neighbours[6] == [(5, EDGES[4])]  # the stairs, seen from upstairs


def test_one_way_edge():
    g = NavGraph()
    g.build(NODES, [GraphEdge(1, 3, 10, bidirectional=False)])
    assert next_ids(g, 1) == [3]
    assert next_ids(g, 3) == []


def test_restricted_parts_are_left_out():
    g = NavGraph()
    secret = GraphNode(7, "D", 1, 0, 1, "door", restricted=True)
    g.build([*NODES, secret], [GraphEdge(1, 7, 1), GraphEdge(1, 3, 10, restricted=True)])
    assert 7 not in g.nodes
    assert next_ids(g, 1) == []
    assert g.nearest_node("D", 1, 0, 1).id == 1  # the restricted node is closer, but not used


def test_build_replaces_the_old_map(graph):
    graph.build(NODES[:2], EDGES[:1])
    assert set(graph.nodes) == {1, 2}
