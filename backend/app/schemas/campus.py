"""Response shapes. The field names are the ones in docs/api-contract.md."""

from typing import Any

from pydantic import BaseModel


class LocationOut(BaseModel):
    locationId: int
    code: str
    name: str
    type: str
    building: str
    floor: int
    x: float | None
    y: float | None
    accessible: bool


class PersonOut(BaseModel):
    personId: int
    fullName: str
    title: str | None
    role: str | None
    department: str | None
    faculty: str | None
    email: str | None
    officeHours: dict[str, Any] | None
    locationId: int | None


class BuildingOut(BaseModel):
    code: str
    name: str
    floors: list[int]


class FloorOut(BaseModel):
    floor: int
    svgUrl: str | None
    widthM: float | None
    heightM: float | None
