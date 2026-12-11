"""ValidationLayer (step C-09, tests UT-NLP-004/005).

The last gate before an answer leaves the language chain. It builds the result from
database records only (the CampusIndex), so a wrong or invented value from a parser, even
from the AI, can at most end in "not found". Two rules, both tested:

  1. every id in the result belongs to a record that exists in the index at call time;
  2. text that a parser produced is never copied into the result. The one exception is the
     "asked" text for a not-found message ("I couldn't find D999"): it is only used when the
     user's OWN sentence contains it word for word.

`verified` is true only for an exact answer: a found place or person. A question to the
user (ambiguous) and "not found" are not verified answers.
"""

import re
from typing import Literal

from pydantic import BaseModel, Field

from app.core.text import fold_tr
from app.nlp.index import CampusIndex, LocationRecord, PersonRecord
from app.nlp.normalizer import code_key
from app.nlp.parsed import Intent, ParsedQuery
from app.nlp.resolver import Resolution

Outcome = Literal["exact", "ambiguous", "none", "unknown"]
_WORDS = re.compile(r"[\w-]+", re.UNICODE)
_MAX_ASKED_WORDS = 4


class ResultItem(BaseModel):
    """One place in an API answer. The names are those of docs/api-contract.md 2.3."""

    locationId: int
    code: str
    name: str
    floor: int


class VerifiedResult(BaseModel):
    intent: Intent
    verified: bool
    outcome: Outcome
    results: list[ResultItem] = Field(default_factory=list)
    options: list[ResultItem] = Field(default_factory=list)  # to choose from / suggestions
    # Not part of the API answer; the answer templates read them.
    places: list[LocationRecord] = Field(default_factory=list, exclude=True)
    option_places: list[LocationRecord] = Field(default_factory=list, exclude=True)
    person: PersonRecord | None = Field(default=None, exclude=True)
    person_options: list[PersonRecord] = Field(default_factory=list, exclude=True)
    asked: str | None = Field(default=None, exclude=True)
    accessible_unmet: bool = Field(default=False, exclude=True)


class ValidationLayer:
    def __init__(self, index: CampusIndex) -> None:
        self._index = index

    def validate(self, parsed: ParsedQuery, resolution: Resolution) -> VerifiedResult:
        intent = parsed.intent
        if intent in (Intent.UNKNOWN, Intent.GENERAL_INFO):
            return VerifiedResult(intent=intent, verified=False, outcome="unknown")

        places = self._real_places(resolution.locations)
        person = None
        if resolution.kind == "exact" and resolution.people:
            person = self._real_person(resolution.people[0])
        asked = self._asked(parsed)

        if resolution.kind == "exact" and (places or person):
            return VerifiedResult(
                intent=intent,
                verified=True,
                outcome="exact",
                results=[_item(p) for p in places],
                places=places,
                person=person,
                accessible_unmet=resolution.accessible_unmet,
            )

        if resolution.kind == "ambiguous" and (places or resolution.people):
            people = [p for p in map(self._real_person, resolution.people) if p is not None]
            offices = self._real_places(
                [
                    office
                    for p in people
                    if p.location_code and (office := self._index.location_by_code(p.location_code))
                ]
            )
            shown = places or offices
            return VerifiedResult(
                intent=intent,
                verified=False,
                outcome="ambiguous",
                options=[_item(p) for p in shown],
                option_places=shown,
                person_options=people,
                asked=asked,
            )

        suggestions = self._real_places(resolution.suggestions)
        return VerifiedResult(
            intent=intent,
            verified=False,
            outcome="none",
            options=[_item(p) for p in suggestions],
            option_places=suggestions,
            person_options=[
                p for p in map(self._real_person, resolution.person_suggestions) if p is not None
            ],
            asked=asked,
        )

    # --------------------------------------------------------------- real records
    def _real_places(self, found: list[LocationRecord]) -> list[LocationRecord]:
        """Fresh copies from the index. A record that is not there, or has no database
        id or floor, cannot be a database row and is dropped."""
        real: list[LocationRecord] = []
        for loc in found:
            row = self._index.location_by_code(loc.code)
            has_db_fields = row is not None and row.id is not None and row.floor is not None
            if row is not None and has_db_fields and all(r.id != row.id for r in real):
                real.append(row)
        return real

    def _real_person(self, person: PersonRecord) -> PersonRecord | None:
        for row in self._index.people:
            if row.id is not None and row.id == person.id and row.full_name == person.full_name:
                return row
        return None

    # ------------------------------------------------------------- the asked text
    @staticmethod
    def _asked(parsed: ParsedQuery) -> str | None:
        """What the user asked for, in the USER's words, or None.

        A parser may say "D999" or "Dr. Fake". Only text that really is in the user's own
        sentence is passed on; anything else is dropped.
        """
        wanted = [
            c for c in (parsed.entities.room, *parsed.room_candidates, parsed.entities.person) if c
        ]
        words = _WORDS.findall(parsed.text)
        for candidate in wanted:
            folded, key = fold_tr(candidate), code_key(candidate)
            for size in range(1, min(_MAX_ASKED_WORDS, len(words)) + 1):
                for start in range(len(words) - size + 1):
                    window = words[start : start + size]
                    joined = " ".join(window)
                    if fold_tr(joined) == folded or code_key(joined) == key:
                        return joined
        return None


def _item(loc: LocationRecord) -> ResultItem:
    assert loc.id is not None and loc.floor is not None  # guaranteed by _real_places
    return ResultItem(locationId=loc.id, code=loc.code, name=loc.name, floor=loc.floor)
