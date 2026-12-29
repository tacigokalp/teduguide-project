"""Shapes of the admin endpoints. The field names are the ones in docs/api-contract.md, 2.6."""

from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    model_validator,
)

from app.nlp.hours import hours_problem
from app.schemas.campus import LocationOut, PersonOut


class LoginIn(BaseModel):
    username: str = Field(min_length=1, max_length=100)
    password: str = Field(min_length=1, max_length=200)


class RefreshIn(BaseModel):
    refreshToken: str = Field(min_length=1, max_length=200)


class TokensOut(BaseModel):
    accessToken: str
    refreshToken: str
    expiresIn: int  # seconds


class AuditOut(BaseModel):
    id: int
    adminId: str
    action: str
    table: str | None
    recordId: int | None
    performedAt: datetime
    diff: dict[str, Any] | None


# ------------------------------------------------------------------ A-18: edit rooms and people


def _readable(hours: dict[str, Any]) -> dict[str, Any]:
    if problem := hours_problem(hours):
        raise ValueError(problem)
    return hours


Hours = Annotated[dict[str, Any], AfterValidator(_readable)]
# Text without spaces around it. PostgreSQL cannot store the character \x00.
_NO_NUL = r"^[^\x00]*$"
Required = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200, pattern=_NO_NUL)
]
Optional200 = Annotated[
    str, StringConstraints(strip_whitespace=True, max_length=200, pattern=_NO_NUL)
]
Code = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, to_upper=True, max_length=30, pattern=r"^[A-Za-z0-9][A-Za-z0-9 .-]*$"
    ),
]
# The types the database knows (models.py, Location).
RoomType = Literal["classroom", "lab", "amphi", "studio", "meeting", "office", "facility", "wc"]


class AdminLocationOut(LocationOut):
    nameTr: str | None
    openingHours: dict[str, Any] | None


class AdminPersonOut(PersonOut):
    room: str | None  # the code of the office, e.g. "D102"


class LocationNew(BaseModel):
    model_config = ConfigDict(extra="forbid")  # a typo in a field name is an error, not ignored

    code: Code
    name: Required
    nameTr: Optional200 | None = None
    type: RoomType
    building: str = Field(max_length=10, pattern=_NO_NUL)
    floor: int = Field(ge=-10, le=50)
    x: float | None = Field(default=None, ge=0, le=1000)
    y: float | None = Field(default=None, ge=0, le=1000)
    accessible: bool = True
    openingHours: Hours | None = None

    @model_validator(mode="after")
    def both_or_none(self) -> "LocationNew":
        if (self.x is None) != (self.y is None):
            raise ValueError("Send both x and y, or neither.")
        return self


class _Edit(BaseModel):
    """Only the fields that were sent are changed."""

    model_config = ConfigDict(extra="forbid")


class LocationEdit(_Edit):
    """The code, the floor and the place on the map are not here: they belong to the map data."""

    name: Required = ""
    nameTr: Optional200 | None = None
    type: RoomType = "classroom"
    accessible: bool = True


class PersonEdit(_Edit):
    fullName: Required = ""
    title: Annotated[Optional200, Field(max_length=50)] | None = None
    role: Annotated[Optional200, Field(max_length=100)] | None = None
    department: Optional200 | None = None
    faculty: Optional200 | None = None
    email: Optional200 | None = None
    officeHours: Hours | None = None
    room: Annotated[str, Field(max_length=30, pattern=_NO_NUL)] | None = None
