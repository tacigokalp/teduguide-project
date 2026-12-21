"""POST /route: what comes in and what goes out (docs/api-contract.md, section 2.4)."""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field

# Ids are 32-bit numbers in the database; a bigger number is a wrong request, not a crash.
Id = Annotated[int, Field(ge=1, le=2_147_483_647)]
Metres = Annotated[float, Field(allow_inf_nan=False)]


class FromNode(BaseModel):
    """A point of the walking map."""

    model_config = ConfigDict(extra="forbid")
    nodeId: Id


class FromLocation(BaseModel):
    """A room, chosen from the list."""

    model_config = ConfigDict(extra="forbid")
    locationId: Id


class FromPosition(BaseModel):
    """A point on the floor plan (WiFi, or a tap on the map)."""

    model_config = ConfigDict(extra="forbid")
    buildingCode: str
    floor: int
    x: Metres
    y: Metres


class RouteIn(BaseModel):
    # "from" is a Python keyword, so the field has another name here.
    start: FromNode | FromLocation | FromPosition = Field(alias="from")
    to: FromLocation
    accessible: bool = False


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
