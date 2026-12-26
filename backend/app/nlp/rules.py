"""RuleIntentParser (step C-06, test UT-NLP-002).

Simple keywords decide the intent; the campus index finds the place or
person. It never fails: the worst answer is Intent.UNKNOWN. It is the last
link of the chain, so the app still works without the language model.

Order of the decision (first match wins):
  1. hours words (kaçta, açılır, open, closes)       -> QUERY_HOURS (+ person if named)
  2. a known person (+ "hoca"/"prof", or no place)   -> FIND_PERSON
  3. info words (hangi katta, which floor, konum)    -> LOCATE
  4. any place (nerede, where, git, or just a name)  -> NAVIGATE
  5. a kind of place ("tuvalet", "nearest toilet")   -> NAVIGATE with facility_type
  6. otherwise                                        -> UNKNOWN

"Where is X" is NAVIGATE (Taci, docs/api-contract.md section 2.3). When the
user's position is unknown, /query shows only the place and adds no route.
"""

import re

from app.core.text import fold_tr
from app.nlp.cues import (
    building_of,
    detect_language,
    drop_negated,
    facility_stems,
    facility_type,
    floor_of,
    has_hours_cue,
    has_info_cue,
    has_nav_cue,
    has_nearest_cue,
    has_person_cue,
    has_where_cue,
    is_calendar_question,
    is_name_noise,
    wants_accessible,
)
from app.nlp.index import CampusIndex
from app.nlp.normalizer import extract_room_codes
from app.nlp.parsed import Entities, Intent, ParsedQuery

_LETTERS_ONLY = re.compile(r"[a-z]+")
_NAME_WORD_MIN = 4  # at least one word of a guessed name has this many letters
_SHAPE_CODE = re.compile(r"[a-z]\d{3,4}")  # "z404": looks like a room code, any block letter
_MAX_GUESS_WORDS = 3
_NEAR_CODE = re.compile(r"[a-hkr](?:\d{1,2}|\d{4})")


class RuleIntentParser:
    timeout_s = 0.05  # LLD 3.3.2: the chain gives the rules 50 ms

    def __init__(self, index: CampusIndex) -> None:
        self._index = index

    async def parse(self, text: str, lang_hint: str | None = None) -> ParsedQuery:
        return self.parse_sync(text, lang_hint)

    @staticmethod
    def _leftover(tokens: list[str], text: str) -> str | None:
        """The words that are left when the question words are taken away, as the user
        wrote them ("libary", "Demirtash"). None when that is not 1-3 plain words."""
        words: list[str] = []
        for token in tokens:
            if is_name_noise(token) or has_hours_cue([token]) or has_person_cue([token]):
                continue
            if not _LETTERS_ONLY.fullmatch(token):
                return None  # a number or a code-like word: not a name
            if len(token) > 2:  # "s" of "dean's", endings like "ye": no name
                words.append(token)
        if not 1 <= len(words) <= _MAX_GUESS_WORDS or max(len(w) for w in words) < _NAME_WORD_MIN:
            return None
        original = [w for w in re.findall(r"[^\W\d_]+", text) if fold_tr(w) in set(words)]
        return " ".join(original) if len(original) == len(words) else None

    def parse_sync(self, text: str, lang_hint: str | None = None) -> ParsedQuery:
        written = text
        text = drop_negated(written)  # "kütüphane değil yemekhane nerede": only the second counts
        tokens = fold_tr(text).split()
        if is_calendar_question(tokens):  # "kayıt ne zaman": no place, whatever a room is called
            return ParsedQuery(
                intent=Intent.GENERAL_INFO,
                language=detect_language(written, lang_hint),
                confidence=0.7,
                parsed_by="rules",
                text=written,
            )
        places = self._index.find_places(text)
        people = self._index.find_people(text, allow_short=has_person_cue(tokens))
        kind = facility_type(tokens)
        nearest = has_nearest_cue(tokens)

        known = tuple(p.code for p in places)
        stems = facility_stems(tokens)
        if stems and (nearest or not known):
            # "mescit nerede" or "nearest prayer room": every place of that kind is a
            # candidate, not only the one whose name matches word for word.
            same_kind = self._index.find_by_name_stems(stems, type_=kind)
            known = tuple(dict.fromkeys([*known, *(p.code for p in same_kind)]))
        # A code-shaped word that is not in the index (e.g. "D999"). Kept so the
        # validation layer (C-09) can answer "not found". It only counts when the
        # text also has a question word; "I need a 100 students" stays UNKNOWN.
        unknown_codes = tuple(
            c for c in extract_room_codes(text) if self._index.location_by_code(c) is None
        )
        # A code with a digit too few or too many ("d23", "d2323"): the resolver offers
        # the real codes that look like it ("D232 or D203?"). Only as ONE glued word.
        near_codes = tuple(t.upper() for t in tokens if _NEAR_CODE.fullmatch(t))
        shaped = tuple(
            t.upper()
            for t in tokens
            if _SHAPE_CODE.fullmatch(t) and self._index.location_by_code(t.upper()) is None
        )  # "Z404": no such block, still a question about a room that does not exist
        unknown_codes = unknown_codes or near_codes or shaped
        alone = len(tokens) == 1  # just "d23" or "D999": a room is the only thing it can be
        wants_place = (
            has_hours_cue(tokens)
            or has_nav_cue(tokens)
            or has_where_cue(tokens)
            or has_info_cue(tokens)
        )
        room_candidates = known or (unknown_codes if wants_place or alone else ())
        # Nothing matched, but the user asks "where is <words>?": the words may be a place
        # name with a typing mistake ("libary nerede"). Hand them to the resolver, which
        # can fix the spelling or say "not found". With "hoca"/"prof" they are a person.
        person_guess: str | None = None
        leftover = self._leftover(tokens, text)
        if leftover and not room_candidates and not people and not kind:
            if has_person_cue(tokens):
                person_guess = leftover
            elif has_where_cue(tokens) or has_nav_cue(tokens):
                room_candidates = (leftover,)
        # "nearest cafeteria": the user does not name one place, the resolver picks
        # the closest of the candidates (or of all places of that type).
        room = None if (nearest and kind) else (room_candidates[0] if room_candidates else None)

        def result(intent: Intent, entities: Entities, confidence: float) -> ParsedQuery:
            return ParsedQuery(
                intent=intent,
                entities=entities.model_copy(
                    update={
                        "facility_type": kind,
                        "floor": floor_of(text),
                        "building": building_of(text),
                    }
                ),
                language=detect_language(text, lang_hint),
                wants_accessible=wants_accessible(tokens),
                confidence=confidence,
                parsed_by="rules",
                text=written,
                room_candidates=room_candidates,
                room_known=bool(known) or not room_candidates,
            )

        # Sure only when exactly one known place was found.
        sure = 0.8 if len(room_candidates) == 1 and known else 0.5

        # A person is meant when the text says "hoca"/"prof" or names no place.
        person = people[0] if people and (has_person_cue(tokens) or not places) else None
        person_name = person.full_name if person else person_guess
        person_office = person.location_code if person else None
        if person and len(people) > 1 and leftover:
            # "kaya hoca": two people have that word. Pass the user's words, not the first
            # match, so the resolver can ask which one.
            person_name, person_office = leftover, None
        confidence = 0.8 if len(people) == 1 else 0.5 if people else 0.4

        if has_hours_cue(tokens) and (person_name or room or room_candidates):
            # "office hours of X": the hours of that person's office, so both are kept.
            if person_name:
                return result(
                    Intent.QUERY_HOURS,
                    Entities(room=room or person_office, person=person_name),
                    confidence,
                )
            return result(Intent.QUERY_HOURS, Entities(room=room), sure)

        if person_name:
            return result(
                Intent.FIND_PERSON, Entities(person=person_name, room=person_office), confidence
            )

        if has_info_cue(tokens) and (room or room_candidates):
            return result(Intent.LOCATE, Entities(room=room), sure)

        if room or room_candidates:
            return result(Intent.NAVIGATE, Entities(room=room), sure)

        if kind:
            return result(Intent.NAVIGATE, Entities(), 0.6)

        return result(Intent.UNKNOWN, Entities(), 0.0)
