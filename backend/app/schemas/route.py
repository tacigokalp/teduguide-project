"""The Route answer. The field names are the ones in docs/api-contract.md, section 2.4."""

from typing import Literal

from pydantic import BaseModel


class RouteStepOut(BaseModel):
    index: int
    type: Literal["walk", "turn", "stairs", "elevator", "arrive"]
    text: str
    textTr: str
    distanceM: float
    floor: int
    turn: Literal["left", "right", "straight"] | None
    polyline: list[tuple[float, float]]


class RouteOut(BaseModel):
    distanceM: float
    etaSec: int
    floorsInvolved: list[int]
    accessible: bool
    steps: list[RouteStepOut]
