"""In-memory campus index used by the fast path and the rule parser (step C-06).

The index is built once from plain records, so the parsers can be tested
without a database. The service that wires /query (Taci, S-11) fills it from
the database rows at start-up.

Matching rules:
  - everything goes through fold_tr, so "Çapın", "CAPIN" and "capin" are equal;
  - room codes are compared with code_key ("A-B013" == "a b013");
  - names and people are matched as WHOLE words (the prototype matched "ar"
    inside "library"; see Project.md section 6.5, defect 11);
  - a Turkish case suffix on the last word is tolerated ("havuzuna" -> "havuzu").
"""

from collections import defaultdict
from collections.abc import Iterable, Iterator
from dataclasses import dataclass
from typing import Any

from app.core.text import fold_tr
from app.nlp.normalizer import code_key, dashed_codes, extract_room_codes

_MIN_WINDOW = 5  # we always look at least this many words; longer if a name needs it
_MIN_STEM = 3
_MIN_SHORT = 2  # shortest word of a name; 2 letters only count next to "hoca"/"prof"

# Turkish suffixes after fold_tr (no dotless i, no accents), longest first.
_SUFFIXES = tuple(
    sorted(
        {
            "i",
            "u",
            "e",
            "a",
            "in",
            "un",
            "ye",
            "ya",
            "na",
            "ne",
            "de",
            "da",
            "te",
            "ta",
            "ni",
            "nu",
            "si",
            "su",
            "la",
            "le",
            "den",
            "dan",
            "ten",
            "tan",
            "nin",
            "nun",
            "ler",
            "lar",
            "ini",
            "unu",
            "ine",
            "ina",
            "una",
            "une",
            "inde",
            "inda",
            "nden",
            "ndan",
            "sine",
            "sina",
        },
        key=len,
        reverse=True,
    )
)

# Titles are not part of a person's name for matching.
_TITLES = frozenset(
    {"prof", "dr", "doc", "assoc", "asst", "yrd", "ogr", "uyesi", "gor", "mr", "ms"}
)


@dataclass(frozen=True)
class LocationRecord:
    """One place. The first four fields are all the parsers (C-06) need; the rest is what
    the resolver and the answer templates (C-09) read. They are filled from the database."""

    code: str
    name: str
    name_tr: str | None = None
    type: str = "facility"
    id: int | None = None
    building: str = ""
    floor: int | None = None
    x: float | None = None
    y: float | None = None
    accessible: bool = True
    opening_hours: dict[str, Any] | None = None


@dataclass(frozen=True)
class PersonRecord:
    full_name: str
    location_code: str | None = None
    id: int | None = None
    title: str | None = None
    role: str | None = None
    office_hours: dict[str, Any] | None = None


def stem_variants(token: str) -> Iterator[str]:
    """The token itself, then the token without one known Turkish suffix."""
    yield token
    for suffix in _SUFFIXES:
        if token.endswith(suffix) and len(token) - len(suffix) >= _MIN_STEM:
            yield token[: -len(suffix)]


class CampusIndex:
    def __init__(
        self, locations: Iterable[LocationRecord], people: Iterable[PersonRecord] = ()
    ) -> None:
        self._by_code: dict[str, LocationRecord] = {}
        self._by_name: dict[str, list[LocationRecord]] = defaultdict(list)
        self._name_tokens: list[tuple[LocationRecord, frozenset[str]]] = []
        self._max_window = _MIN_WINDOW
        for loc in locations:
            self._by_code[code_key(loc.code)] = loc
            tokens: set[str] = set()
            for label in (loc.name, loc.name_tr):
                key = fold_tr(label) if label else ""
                if key and loc not in self._by_name[key]:
                    self._by_name[key].append(loc)
                if key:
                    tokens.update(key.split())
                    self._max_window = max(self._max_window, len(key.split()))
            self._name_tokens.append((loc, frozenset(tokens)))

        self._people: list[PersonRecord] = list(people)
        self._by_person_token: dict[str, list[PersonRecord]] = defaultdict(list)
        self._by_full_name: dict[str, list[PersonRecord]] = defaultdict(list)
        for person in self._people:
            full = fold_tr(person.full_name)
            self._by_full_name[full].append(person)
            for token in full.split():
                if token not in _TITLES and len(token) >= _MIN_SHORT:
                    self._by_person_token[token].append(person)

    # ------------------------------------------------------------- everything
    @property
    def locations(self) -> list[LocationRecord]:
        return list(self._by_code.values())

    @property
    def people(self) -> list[PersonRecord]:
        return list(self._people)

    def location_by_id(self, location_id: int) -> LocationRecord | None:
        return next((loc for loc in self._by_code.values() if loc.id == location_id), None)

    # ----------------------------------------------------------- locations
    def location_by_code(self, text: str) -> LocationRecord | None:
        return self._by_code.get(code_key(text))

    def keep_codes_whole(self, text: str) -> str:
        """Write each dashed code we know as one word, before the text is cut into words.

        "D0-13 nerede" -> "d0_13  nerede". Without this the words would be "d0", "13" and
        the hyphen, which tells D0-13 from D013, would be gone. Unknown codes stay as typed.
        """
        for match, key in reversed(dashed_codes(text)):
            if key in self._by_code:
                text = f"{text[: match.start()]}{key} {text[match.end() :]}"
        return text

    def match_phrase(self, tokens: list[str]) -> list[LocationRecord]:
        """Locations whose code or name is exactly these (folded) words."""
        if not tokens:
            return []
        by_code = self._by_code.get(code_key(" ".join(tokens)))
        if by_code is not None:
            return [by_code]
        for last in stem_variants(tokens[-1]):
            found = self._by_name.get(" ".join([*tokens[:-1], last]))
            if found:
                return list(found)
        return []

    def find_places(self, text: str) -> list[LocationRecord]:
        """Known locations mentioned anywhere in the text, in order, no duplicates."""
        tokens = fold_tr(text).split()
        found: dict[str, LocationRecord] = {}
        i = 0
        while i < len(tokens):
            hit: tuple[int, list[LocationRecord]] | None = None
            for length in range(min(self._max_window, len(tokens) - i), 0, -1):
                records = self.match_phrase(tokens[i : i + length])
                if records:
                    hit = (length, records)
                    break
            if hit is None:
                i += 1
                continue
            for record in hit[1]:
                found.setdefault(record.code, record)
            i += hit[0]
        # "d232ye" (suffix glued to the code) is only visible to the code regex.
        for code in extract_room_codes(text):
            by_code = self.location_by_code(code)
            if by_code is not None:
                found.setdefault(by_code.code, by_code)
        return list(found.values())

    # -------------------------------------------------------------- people
    def person_by_full_name(self, tokens: list[str]) -> list[PersonRecord]:
        return list(self._by_full_name.get(" ".join(tokens), []))

    def find_people(self, text: str, allow_short: bool = False) -> list[PersonRecord]:
        """People whose name has a WHOLE word that is also a word of the text.

        Two-letter words (a surname like "Ar") only count when allow_short is set,
        i.e. when the text also says "hoca", "prof" or similar.
        """
        found: dict[str, PersonRecord] = {}
        shortest = _MIN_SHORT if allow_short else _MIN_STEM
        for token in fold_tr(text).split():
            if len(token) < shortest:
                continue
            for variant in stem_variants(token):
                for person in self._by_person_token.get(variant, []):
                    found.setdefault(person.full_name, person)
        return list(found.values())

    def find_by_name_stems(
        self, stems: tuple[str, ...], type_: str | None = None
    ) -> list[LocationRecord]:
        """Locations with a name word that starts with one of the stems ("mescit" -> "Mescidi")."""
        return [
            loc
            for loc, tokens in self._name_tokens
            if (type_ is None or loc.type == type_)
            and any(t.startswith(stem) for t in tokens for stem in stems)
        ]
