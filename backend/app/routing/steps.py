"""Turn a path (a list of nodes) into instructions: "Walk 18 m", "Turn left..." (A-12).

It works in three moves:
  1. split_into_pieces: nodes in the same direction become one piece, a stairs or lift ride too
  2. merge_short_walks: a walk under 2 m (door -> corridor) is not worth its own instruction
  3. build_route: every piece becomes one step with an English and a Turkish text
"""

import math
from dataclasses import dataclass

from app.routing.graph import GraphNode
from app.routing.planner import Path
from app.schemas.route import RouteOut, RouteStepOut

STRAIGHT_BELOW = 30.0  # degrees: a smaller bend is not a turn
TURN_AROUND_ABOVE = 150.0  # degrees
SHORT_WALK = 2.0  # metres

WALK_SPEED = 1.2  # metres per second
ACCESSIBLE_SPEED = 0.9
SECONDS_PER_STAIR_FLOOR = 6
SECONDS_PER_LIFT_RIDE = 30


@dataclass
class Piece:
    kind: str  # "walk", "stairs" or "elevator"
    nodes: list[GraphNode]
    metres: float
    # Directions in degrees. Only a walk has them.
    start_heading: float = 0.0
    end_heading: float = 0.0
    # Where you look just before this walk starts. None = we do not know (route start, lift door).
    facing: float | None = None


def heading(a: GraphNode, b: GraphNode) -> float:
    """The direction from a to b on the plan: 0 = right, 90 = up, 180 = left, -90 = down."""
    return math.degrees(math.atan2(b.y - a.y, b.x - a.x))


def turn_angle(old: float, new: float) -> float:
    """How much you turn, from -180 to 180. Positive = left, negative = right."""
    return (new - old + 180) % 360 - 180


def is_straight(old: float, new: float) -> bool:
    return abs(turn_angle(old, new)) < STRAIGHT_BELOW


def split_into_pieces(path: Path) -> list[Piece]:
    pieces: list[Piece] = []
    for i, edge in enumerate(path.edges):
        a = path.nodes[i]
        b = path.nodes[i + 1]
        kind = edge.kind if edge.kind in ("stairs", "elevator") else "walk"
        direction = heading(a, b)
        last = pieces[-1] if pieces else None

        if (
            last
            and last.kind == kind
            and (kind != "walk" or is_straight(last.end_heading, direction))
        ):
            last.nodes.append(b)
            last.metres += edge.weight_m
            last.end_heading = direction
        else:
            pieces.append(Piece(kind, [a, b], edge.weight_m, direction, direction))
    return pieces


def merge_short_walks(pieces: list[Piece]) -> list[Piece]:
    """Join walks under 2 m to the walk next to them, and set where you look before each walk."""
    merged: list[Piece] = []
    for piece in pieces:
        last = merged[-1] if merged else None
        if piece.kind != "walk" or last is None or last.kind != "walk":
            merged.append(piece)
        elif last.metres < SHORT_WALK:
            # Out of a door, then along the corridor. Keep the corridor, remember the door:
            # you look out of the door, so the corridor starts with a turn.
            if last.facing is None:
                last.facing = last.start_heading
            last.start_heading = piece.start_heading
            last.end_heading = piece.end_heading
            join(last, piece)
        elif piece.metres < SHORT_WALK:
            join(last, piece)  # the last step to a door, or a small jump sideways
        elif is_straight(last.end_heading, piece.start_heading):
            join(last, piece)  # straight on again after a small jump sideways
            last.end_heading = piece.end_heading
        else:
            piece.facing = last.end_heading
            merged.append(piece)
    return merged


def join(first: Piece, second: Piece) -> None:
    first.nodes = first.nodes + second.nodes[1:]
    first.metres += second.metres


def walk_step(piece: Piece) -> RouteStepOut:
    metres = max(1, round(piece.metres))
    text = f"Walk {metres} m"
    text_tr = f"{metres} m yürüyün"
    step = make_step("walk", text, text_tr, piece)
    if piece.facing is None:
        return step

    angle = turn_angle(piece.facing, piece.start_heading)
    if abs(angle) < STRAIGHT_BELOW:
        step.turn = "straight"
        return step

    step.type = "turn"
    step.turn = "left" if angle > 0 else "right"
    if abs(angle) > TURN_AROUND_ABOVE:
        step.text = f"Turn around and walk {metres} m"
        step.textTr = f"Geri dönün ve {metres} m yürüyün"
    elif step.turn == "left":
        step.text = f"Turn left and walk {metres} m"
        step.textTr = f"Sola dönün ve {metres} m yürüyün"
    else:
        step.text = f"Turn right and walk {metres} m"
        step.textTr = f"Sağa dönün ve {metres} m yürüyün"
    return step


def floor_change_step(piece: Piece) -> RouteStepOut:
    to_floor = piece.nodes[-1].floor
    floors = to_floor - piece.nodes[0].floor
    up = floors > 0
    way = "up" if up else "down"
    way_tr = "çıkın" if up else "inin"
    if piece.kind == "elevator":
        return make_step(
            "elevator",
            f"Take the lift {way} to floor {to_floor}",
            f"Asansörle {to_floor}. kata {way_tr}",
            piece,
        )
    count = abs(floors)
    return make_step(
        "stairs",
        f"Take the stairs {way} {count} floor{'s' if count > 1 else ''}",
        f"Merdivenden {count} kat {way_tr}",
        piece,
    )


def arrive_step(pieces: list[Piece], goal: GraphNode, destination: str) -> RouteStepOut:
    text = f"You have arrived at {destination}"
    text_tr = f"{destination} konumuna vardınız"
    # A short last piece is the way from the corridor to the door: it tells the side.
    if (
        len(pieces) >= 2
        and pieces[-1].kind == pieces[-2].kind == "walk"
        and pieces[-1].metres < SHORT_WALK
    ):
        angle = turn_angle(pieces[-2].end_heading, pieces[-1].start_heading)
        text += f". It is on your {'left' if angle > 0 else 'right'}"
        text_tr += f". {'Solunuzda' if angle > 0 else 'Sağınızda'}"
    return make_step("arrive", text, text_tr, Piece("walk", [goal], 0))


def make_step(type: str, text: str, text_tr: str, piece: Piece) -> RouteStepOut:
    first = piece.nodes[0]
    is_walk = piece.kind == "walk"
    return RouteStepOut(
        index=0,  # numbered at the end
        type=type,  # type: ignore[arg-type]
        text=text,
        textTr=text_tr,
        # Metres on the stairs or in the lift are not shown as walking.
        distanceM=round(piece.metres, 1) if is_walk else 0,
        floor=first.floor,
        turn=None,
        polyline=[(n.x, n.y) for n in piece.nodes] if is_walk else [(first.x, first.y)],
    )


def build_route(path: Path, destination: str, accessible: bool = False) -> RouteOut:
    pieces = split_into_pieces(path)
    arrive = arrive_step(pieces, path.nodes[-1], destination)  # needs the short last piece
    pieces = merge_short_walks(pieces)

    steps = [walk_step(p) if p.kind == "walk" else floor_change_step(p) for p in pieces]
    steps.append(arrive)
    for i, step in enumerate(steps):
        step.index = i

    walked = sum(p.metres for p in pieces if p.kind == "walk")
    seconds = walked / (ACCESSIBLE_SPEED if accessible else WALK_SPEED)
    for p in pieces:
        if p.kind == "stairs":
            seconds += SECONDS_PER_STAIR_FLOOR * abs(p.nodes[-1].floor - p.nodes[0].floor)
        elif p.kind == "elevator":
            seconds += SECONDS_PER_LIFT_RIDE

    return RouteOut(
        distanceM=round(walked, 1),
        etaSec=round(seconds),
        floorsInvolved=sorted({n.floor for n in path.nodes}),
        accessible=accessible,
        steps=steps,
    )
