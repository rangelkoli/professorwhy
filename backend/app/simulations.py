"""Declarative whiteboard demonstrations attached to a narrated beat."""

from typing import Annotated, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, ValidationError, field_validator, model_validator

Label = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=16)]
Amount = Annotated[float, Field(strict=True, ge=0, le=1e9, allow_inf_nan=False)]


class SimulationData(BaseModel):
    model_config = ConfigDict(extra="forbid")


class MotionTrack(SimulationData):
    label: Label
    object: Literal["cart", "ball", "block"]
    speed: Amount
    acceleration: Amount


class Motion(SimulationData):
    kind: Literal["motion"]
    seconds: Annotated[float, Field(strict=True, ge=0.1, le=60, allow_inf_nan=False)]
    tracks: Annotated[list[MotionTrack], Field(min_length=1, max_length=2)]

    @model_validator(mode="after")
    def has_motion(self) -> Self:
        if not any(track.speed or track.acceleration for track in self.tracks):
            raise ValueError("At least one object must move")
        return self


class ChangeTrack(SimulationData):
    label: Label
    start: Amount
    end: Amount


class Change(SimulationData):
    kind: Literal["change"]
    unit: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=8)]
    tracks: Annotated[list[ChangeTrack], Field(min_length=1, max_length=2)]

    @model_validator(mode="after")
    def has_change(self) -> Self:
        if all(track.start == track.end for track in self.tracks):
            raise ValueError("At least one quantity must change")
        return self


class Transfer(SimulationData):
    kind: Literal["transfer"]
    label: Label
    stops: Annotated[list[Label], Field(min_length=2, max_length=4)]

    @model_validator(mode="after")
    def distinct_neighbors(self) -> Self:
        if any(a == b for a, b in zip(self.stops, self.stops[1:])):
            raise ValueError("Adjacent stops must differ")
        return self


Simulation = Annotated[Motion | Change | Transfer, Field(discriminator="kind")]


class IllustratedBeat(BaseModel):
    simulation: Simulation | None = None

    @field_validator("simulation", mode="wrap")
    @classmethod
    def optional_simulation(cls, value, handler):
        try:
            return handler(value)
        except ValidationError:
            # An unusable illustration must not discard the narration and board.
            return None
