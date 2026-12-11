"""FastPathParser (step C-06, test UT-NLP-002).

The cheapest and most common case: the text is ONLY a place (or a person's
full name) plus filler words, e.g. "D232", "d 232 nerede?", "take me to
D232", "yüzme havuzu". It answers in microseconds, needs no network and costs
nothing. Anything else returns None, which means "not my job".

A place alone means NAVIGATE (docs/api-contract.md section 2.3). If the user's
position is unknown, /query shows only the place and adds no route.
"""

from app.core.text import fold_tr
from app.nlp.cues import detect_language, is_filler
from app.nlp.index import CampusIndex
from app.nlp.parsed import Entities, Intent, ParsedQuery


class FastPathParser:
    timeout_s = 0.05  # LLD 3.3.2: the chain gives the fast path 50 ms

    def __init__(self, index: CampusIndex) -> None:
        self._index = index

    async def parse(self, text: str, lang_hint: str | None = None) -> ParsedQuery | None:
        return self.parse_sync(text, lang_hint)

    def parse_sync(self, text: str, lang_hint: str | None = None) -> ParsedQuery | None:
        tokens = fold_tr(text).split()
        rest = [t for t in tokens if not is_filler(t)]
        if not rest:
            return None
        language = detect_language(text, lang_hint)

        # "D232'e git" leaves a lone "e" or "a" behind; they are also block letters,
        # so they are only dropped when the full phrase finds nothing.
        places = self._index.match_phrase(rest)
        if not places and len(rest) > 1 and rest[-1] in ("e", "a"):
            rest = rest[:-1]
            places = self._index.match_phrase(rest)
        if len(places) == 1:  # two places with the same name: let the rules ask
            place = places[0]
            return ParsedQuery(
                intent=Intent.NAVIGATE,
                entities=Entities(room=place.code),
                language=language,
                confidence=1.0,
                parsed_by="fastpath",
                text=text,
                room_candidates=(place.code,),
            )

        people = self._index.person_by_full_name(rest)
        if len(people) == 1:
            person = people[0]
            return ParsedQuery(
                intent=Intent.FIND_PERSON,
                entities=Entities(person=person.full_name, room=person.location_code),
                language=language,
                confidence=1.0,
                parsed_by="fastpath",
                text=text,
                room_candidates=(person.location_code,) if person.location_code else (),
            )
        return None
