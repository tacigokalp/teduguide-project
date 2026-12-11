"""Shared result types of the language chain (step C-06).

Every parser (fast path, rules, later the OpenAI parser) returns the same
ParsedQuery, so they can be chained and compared. Field names follow
LLD section 3.3.2; the intent names are the ones in docs/api-contract.md 2.3.
"""

from enum import Enum
from typing import Literal, Protocol

from pydantic import BaseModel, ConfigDict, Field

Language = Literal["tr", "en", "unknown"]


class Intent(str, Enum):
    NAVIGATE = "navigate"
    LOCATE = "locate"
    QUERY_HOURS = "query_hours"
    FIND_PERSON = "find_person"
    GENERAL_INFO = "general_info"
    UNKNOWN = "unknown"


class Entities(BaseModel):
    """What the user mentioned. A parser only SUGGESTS these; the database decides."""

    model_config = ConfigDict(frozen=True)

    room: str | None = None  # location code, e.g. "D232"
    person: str | None = None  # full name as stored, e.g. "Aylin Demirtaş"
    # One of the database types (classroom, lab, amphi, studio, meeting, office,
    # facility, wc), e.g. "wc" for "nearest toilet".
    facility_type: str | None = None
    floor: int | None = None  # 0 = ground floor, -1 = basement
    building: str | None = None  # block letter, e.g. "D"


class ParsedQuery(BaseModel):
    model_config = ConfigDict(frozen=True)

    intent: Intent
    entities: Entities = Field(default_factory=Entities)
    language: Language = "unknown"
    wants_accessible: bool = False
    confidence: float = Field(default=1.0, ge=0.0, le=1.0)
    parsed_by: Literal["fastpath", "cache", "llm", "rules"]
    text: str  # the user's original text
    # Every location code the text may mean (more than one = ambiguous). With a
    # "nearest ..." question this holds all places of that kind and entities.room
    # is None: the resolver picks the nearest one.
    room_candidates: tuple[str, ...] = ()
    # False when the code looks valid but is not in the campus index (e.g. "D999").
    # The validation layer (C-09) answers "not found" for it.
    room_known: bool = True


class IntentParser(Protocol):
    """The interface of LLD 3.3.2. None means "cannot handle, ask the next parser"."""

    timeout_s: float

    async def parse(self, text: str, lang_hint: str | None = None) -> ParsedQuery | None: ...
