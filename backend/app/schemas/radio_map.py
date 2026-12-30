"""The WiFi map an admin sends to POST /admin/recalibrate (A-20).

Made by tools/train_positioning.py (radio_map_gp.json). Everything is checked here, because a
broken map would reach every phone. Same shape as GpRadioMap in LocalGpEstimator.ts.
"""

from typing import Annotated, Any, Literal, Self

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, model_validator

Positive = Annotated[float, Field(gt=0)]


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class MapMetrics(_Strict):
    floorAcc: float = Field(ge=0, le=1)
    medianM: float = Field(ge=0)
    p90M: float = Field(ge=0)


class MapPoint(_Strict):
    x: float
    y: float
    v: list[float]  # the signal of every AP of the map, in dBm


class MapFloor(_Strict):
    f: int
    aps: list[int] = Field(min_length=1)
    cells: list[tuple[float, float]] = Field(min_length=1)
    points: list[MapPoint] = Field(min_length=1)


class GpMapIn(_Strict):
    method: Literal["gp"]
    building: str = Field(min_length=1, max_length=10)
    version: str | None = None
    checksum: str | None = None
    metrics: MapMetrics  # without numbers nobody can say if the map is better
    missingDbm: float
    minKnownAps: int = Field(ge=1)
    lengthM: Positive
    sigmaF: Positive
    sigmaN: Positive
    sigmaScan: Positive
    temperature: Positive
    aps: list[str] = Field(min_length=1)
    floorAps: list[int] = Field(min_length=1)
    floors: list[MapFloor] = Field(min_length=1)

    @model_validator(mode="after")
    def parts_fit_together(self) -> Self:
        count = len(self.aps)
        for used in (self.floorAps, *(f.aps for f in self.floors)):
            if not all(0 <= i < count for i in used):
                raise ValueError("A floor uses an AP number that is not in `aps`.")
        if any(len(p.v) != count for f in self.floors for p in f.points):
            raise ValueError("Every point needs one signal value for every AP.")
        if len({f.f for f in self.floors}) != len(self.floors):
            raise ValueError("A floor is in the map twice.")
        return self


def _checked(raw: dict[str, Any]) -> dict[str, Any]:
    GpMapIn.model_validate(raw)
    return raw  # as it was sent: the version name is a fingerprint of the content


CheckedMap = Annotated[dict[str, Any], AfterValidator(_checked)]


class RecalibrateOut(BaseModel):
    version: str
    building: str
    previousVersion: str | None
    metrics: MapMetrics
