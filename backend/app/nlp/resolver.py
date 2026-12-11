"""EntityResolver (step C-09, tests UT-NLP-004/005).

A parser only SUGGESTS what the user means ("D232", "libary", "Çapın"). The resolver finds
the real room or person in the campus data, or says it cannot. It never invents anything:
every record it returns comes out of the CampusIndex, which is filled from the database.

Decision rules (LLD 3.3.3, Project.md C6):
  1. exact code, or exact full name        -> score 1.0 and decisive
  2. otherwise a fuzzy score 0..0.99 (rapidfuzz) on the folded code and name text
  3. score >= min_accept and the runner-up at least `margin` lower  -> "exact"
  4. several close candidates, or min_suggest <= score < min_accept  -> "ambiguous"
     (at most 3 options, the user chooses)
  5. below min_suggest                                               -> "none" + suggestions
A kind of place ("nearest toilet") is a different question: pick the nearest one that fits.
"""

import math
from dataclasses import dataclass, field
from typing import Literal

from rapidfuzz import fuzz

from app.core.text import fold_tr
from app.nlp.index import CampusIndex, LocationRecord, PersonRecord
from app.nlp.normalizer import code_key
from app.nlp.parsed import Intent, ParsedQuery

MIN_ACCEPT = 0.88
MIN_SUGGEST = 0.70
MARGIN = 0.05
MAX_OPTIONS = 3
_MIN_FUZZY = 4  # words shorter than this are never matched fuzzily
MIN_HINT = 0.20  # below this a "suggestion" would only be noise
_FLOOR_PENALTY_M = 50.0  # one floor counts like this many metres when choosing the nearest
_TITLES = frozenset({"prof", "dr", "doc", "assoc", "asst", "yrd", "ogr", "uyesi", "gor"})

Kind = Literal["exact", "ambiguous", "none"]


@dataclass(frozen=True)
class Origin:
    """Where the user is (the API gives a graph node; the service turns it into this)."""

    floor: int
    x: float
    y: float


@dataclass(frozen=True)
class Resolution:
    kind: Kind
    locations: list[LocationRecord] = field(default_factory=list)  # the answer, or the options
    people: list[PersonRecord] = field(default_factory=list)
    suggestions: list[LocationRecord] = field(default_factory=list)  # only when kind is "none"
    person_suggestions: list[PersonRecord] = field(default_factory=list)
    score: float = 0.0
    # The user needs a step-free place, none exists, and the nearest ordinary one is offered.
    accessible_unmet: bool = False


class EntityResolver:
    def __init__(
        self,
        index: CampusIndex,
        min_accept: float = MIN_ACCEPT,
        min_suggest: float = MIN_SUGGEST,
        margin: float = MARGIN,
    ) -> None:
        self._index = index
        self._min_accept = min_accept
        self._min_suggest = min_suggest
        self._margin = margin
        self._texts = {
            loc.code: fold_tr(f"{loc.code} {loc.name} {loc.name_tr or ''}")
            for loc in index.locations
        }
        self._names = {
            loc.code: {fold_tr(n) for n in (loc.name, loc.name_tr) if n} for loc in index.locations
        }

    # ------------------------------------------------------------------ entry point
    def resolve(
        self, parsed: ParsedQuery, origin: Origin | None = None, accessible: bool = False
    ) -> Resolution:
        entities = parsed.entities
        if parsed.intent in (Intent.UNKNOWN, Intent.GENERAL_INFO):
            return Resolution("none")
        if entities.person and parsed.intent in (Intent.FIND_PERSON, Intent.QUERY_HOURS):
            return self.resolve_person(entities.person)

        known = [self._index.location_by_code(c) for c in parsed.room_candidates]
        candidates = [loc for loc in known if loc is not None]
        wants_a_kind = entities.room is None and (entities.facility_type or candidates)
        if wants_a_kind:
            return self._nearest(candidates, parsed, origin, accessible or parsed.wants_accessible)
        if candidates and parsed.room_known:
            return self._among(candidates, origin)
        query = entities.room or (parsed.room_candidates[0] if parsed.room_candidates else None)
        if not query:
            return Resolution("none")
        found = self.resolve_room(query, origin)
        if found.kind == "none" and not parsed.room_known:
            # "demirtash nerede": no such place, but the words may be somebody's name.
            person = self.resolve_person(query)
            if person.kind != "none":
                return person
        return found

    # ---------------------------------------------------------------------- rooms
    def resolve_room(self, query: str, origin: Origin | None = None) -> Resolution:
        """A code or a name as typed (maybe misspelled) -> the real place."""
        folded = fold_tr(query)
        key = code_key(query)
        if not folded:
            return Resolution("none")

        exact = [
            loc
            for loc in self._index.locations
            if code_key(loc.code) == key or folded in self._names[loc.code]
        ]
        if exact:
            return self._among(exact, origin, score=1.0)

        scored = sorted(
            ((self._score(folded, key, loc), loc) for loc in self._index.locations),
            key=lambda pair: (-pair[0], pair[1].code),
        )
        if not scored:
            return Resolution("none")
        best = scored[0][0]
        runner_up = scored[1][0] if len(scored) > 1 else 0.0
        if best >= self._min_accept and best - runner_up >= self._margin:
            return Resolution("exact", locations=[scored[0][1]], score=best)
        if best >= self._min_suggest:
            # Best score first. Only the near-ties are put in order by distance/code.
            tied = [loc for s, loc in scored if s >= best - self._margin]
            rest = [loc for s, loc in scored if self._min_suggest <= s < best - self._margin]
            options = [*self._order(tied, origin), *rest][:MAX_OPTIONS]
            return Resolution("ambiguous", locations=options, score=best)
        hints = [loc for s, loc in scored if s >= MIN_HINT][:MAX_OPTIONS]
        return Resolution("none", suggestions=hints, score=best)

    def _score(self, folded: str, key: str, loc: LocationRecord) -> float:
        by_code = fuzz.ratio(key, code_key(loc.code)) / 100 if len(key) >= 3 else 0.0
        by_text = fuzz.token_set_ratio(folded, self._texts[loc.code]) / 100  # the guide's rule
        return min(0.99, max(by_code, by_text, self._by_words(folded.split(), loc)))

    def _by_words(self, words: list[str], loc: LocationRecord) -> float:
        """Word by word, so a typo in one word still scores high ("libary" ~ "library").

        token_set_ratio on the whole text gives only 48 for "libary"; compared word with
        word it is 92. Words of the name that nothing in the query matches cost a little,
        so "Library" beats "Library Meeting Room" for a misspelled "libary".
        """
        best = 0.0
        for label in self._names[loc.code]:
            theirs = label.split()
            if not theirs or not words:
                continue
            ratios = [[fuzz.ratio(w, t) / 100 for t in theirs] for w in words]
            mean = sum(max(row) for row in ratios) / len(words)
            matched = sum(1 for j in range(len(theirs)) if any(row[j] >= 0.8 for row in ratios))
            best = max(best, mean * 0.97 ** (len(theirs) - matched))
        return best

    def _among(
        self, found: list[LocationRecord], origin: Origin | None, score: float = 1.0
    ) -> Resolution:
        if len(found) == 1:
            return Resolution("exact", locations=found, score=score)
        return Resolution(
            "ambiguous", locations=self._order(found, origin)[:MAX_OPTIONS], score=score
        )

    # ---------------------------------------------------------------- kinds of place
    def _nearest(
        self,
        candidates: list[LocationRecord],
        parsed: ParsedQuery,
        origin: Origin | None,
        accessible: bool,
    ) -> Resolution:
        entities = parsed.entities
        pool = candidates
        if not pool and entities.facility_type and entities.facility_type != "facility":
            pool = [loc for loc in self._index.locations if loc.type == entities.facility_type]
        if not pool:  # "facility" is too general to pick from: nothing to offer
            return Resolution("none")
        unmet = accessible and not any(loc.accessible for loc in pool)
        for keep in (
            (lambda loc: loc.accessible) if accessible else None,
            (lambda loc: loc.building == entities.building) if entities.building else None,
            (lambda loc: loc.floor == entities.floor) if entities.floor is not None else None,
        ):
            if keep is not None and any(keep(loc) for loc in pool):
                pool = [loc for loc in pool if keep(loc)]  # a filter never empties the pool
        ordered = self._order(pool, origin)
        return Resolution(
            "exact",
            locations=ordered[:1],
            suggestions=ordered[1 : 1 + MAX_OPTIONS],
            accessible_unmet=unmet,
        )

    @staticmethod
    def _order(found: list[LocationRecord], origin: Origin | None) -> list[LocationRecord]:
        """Nearest first when we know where the user is, otherwise by code (LLD 3.3.3)."""
        if origin is None:
            return sorted(found, key=lambda loc: loc.code)

        def distance(loc: LocationRecord) -> tuple[float, str]:
            if loc.floor is None or loc.x is None or loc.y is None:
                return (math.inf, loc.code)
            walk = math.hypot(loc.x - origin.x, loc.y - origin.y)
            return (abs(loc.floor - origin.floor) * _FLOOR_PENALTY_M + walk, loc.code)

        return sorted(found, key=distance)

    # ---------------------------------------------------------------------- people
    def resolve_person(self, name: str) -> Resolution:
        """Whole words only: "ar" is a word of "Ece Ar", it is not a piece of "library"."""
        words = [w for w in fold_tr(name).split() if w not in _TITLES]
        if not words:
            return Resolution("none")
        people = self._index.people

        def tokens(person: PersonRecord) -> list[str]:
            return [w for w in fold_tr(person.full_name).split() if w not in _TITLES]

        whole = [p for p in people if tokens(p) == words]
        if not whole:
            whole = [p for p in people if all(w in tokens(p) for w in words)]
        if len(whole) == 1:
            return self._person_found(whole)
        if len(whole) > 1:
            return Resolution(
                "ambiguous",
                people=sorted(whole, key=lambda p: p.full_name)[:MAX_OPTIONS],
                score=1.0,
            )

        def similarity(person: PersonRecord) -> float:
            theirs = tokens(person)
            if not theirs:
                return 0.0
            # A one-letter slip in a 2-3 letter word is no typo we can trust ("ary" vs "Ar"):
            # such short words must match a whole word exactly.
            return min(
                (1.0 if w in theirs else 0.0)
                if len(w) < _MIN_FUZZY
                else max(fuzz.ratio(w, t) for t in theirs) / 100
                for w in words
            )

        scored = sorted(((similarity(p), p) for p in people), key=lambda x: (-x[0], x[1].full_name))
        best = scored[0][0] if scored else 0.0
        runner_up = scored[1][0] if len(scored) > 1 else 0.0
        if best >= self._min_accept and best - runner_up >= self._margin:
            return self._person_found([scored[0][1]], best)
        if best >= self._min_suggest:
            options = [p for s, p in scored if s >= self._min_suggest][:MAX_OPTIONS]
            return Resolution("ambiguous", people=options, score=best)
        hints = [p for s, p in scored if s >= MIN_HINT][:MAX_OPTIONS]
        return Resolution("none", person_suggestions=hints, score=best)

    def _person_found(self, people: list[PersonRecord], score: float = 1.0) -> Resolution:
        office = self._index.location_by_code(people[0].location_code or "")
        return Resolution("exact", locations=[office] if office else [], people=people, score=score)
