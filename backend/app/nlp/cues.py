"""Cue words that show what the user wants (step C-06).

All words are folded (fold_tr): lower case, no Turkish letters. Turkish glues
endings to words ("giderim", "hocanin"), so some cues are PREFIXES.

Decision (Taci, docs/api-contract.md section 2.3): "where is X" means NAVIGATE.
When the user's position is unknown, /query shows only the place. LOCATE is
kept for questions that want information about the place ("which floor?").
"""

import re
from collections.abc import Iterable

from app.core.text import fold_tr
from app.nlp.parsed import Language

_NAV_EXACT = frozenset(
    {"take", "go", "get", "navigate", "route", "directions", "direction", "walk"}
)
_NAV_PREFIX = ("git", "gid", "gotur", "tarif", "yol", "yonlendir")

# "where is X", "X nerede": the user wants to GO there (NAVIGATE).
_WHERE_EXACT = frozenset({"where"})
_WHERE_PREFIX = ("nerede", "nerde", "neresi")

# "which floor", "konum": the user wants INFORMATION about the place (LOCATE).
_INFO_EXACT = frozenset({"whereabouts", "location"})
_INFO_PREFIX = ("konum",)

_HOURS_EXACT = frozenset(
    {
        "open",
        "opens",
        "opening",
        "close",
        "closes",
        "closing",
        "hours",
        "acik",
        "kapali",
        "when",
        "zaman",
    }
)
_HOURS_PREFIX = ("kacta", "kaca", "acilir", "acilis", "kapanir", "kapanis", "saat")

_PERSON_EXACT = frozenset({"dr", "doc"})
_PERSON_PREFIX = ("hoca", "prof", "ogretim", "docent", "asistan")

_NEAREST_EXACT = frozenset({"nearest", "closest", "near", "nearby"})
_NEAREST_PREFIX = ("yakin",)  # "en yakın", "yakınımdaki"

_ACCESSIBLE_EXACT = frozenset(
    {"accessible", "accessibility", "wheelchair", "wheelchairs", "disabled", "stepfree"}
)
_ACCESSIBLE_PREFIX = ("engelli", "tekerlekli", "erisilebilir", "erisilebilirlik")

# word -> (database type, name stems). The database types are those of the CHECK
# constraint in app/db/models.py. Cafeterias, prayer rooms and the like are all type
# "facility", so they are found by NAME STEMS ("mescit" finds "Kadın Mescidi").
_FACILITY_WORDS: tuple[tuple[str, frozenset[str], tuple[str, ...], tuple[str, ...]], ...] = (
    (
        "wc",
        frozenset({"wc", "toilet", "toilets", "restroom", "restrooms", "bathroom", "lavabo"}),
        ("tuvalet",),
        (),
    ),
    ("lab", frozenset({"lab", "labs", "laboratory"}), ("laboratuvar",), ()),
    ("amphi", frozenset({"amphi", "amphitheater", "amphitheatre", "auditorium"}), ("amfi",), ()),
    ("classroom", frozenset({"classroom", "classrooms"}), ("derslik",), ()),
    (
        "facility",
        frozenset({"cafeteria", "canteen", "refectory"}),
        ("kafeterya", "yemekhane", "kantin"),
        ("cafeteria", "kafeterya", "refectory", "yemekhane", "kantin"),
    ),
    (
        "facility",
        frozenset({"prayer"}),
        ("mescit", "mescid", "ibadethane"),
        ("prayer", "mescit", "mescid", "ibadethane"),
    ),
    ("facility", frozenset({"library"}), ("kutuphane",), ("library", "kutuphane")),
    (
        "facility",
        frozenset({"printing", "photocopy"}),
        ("fotokopi", "baski"),
        ("print", "fotokopi", "baski"),
    ),
)

# Words that carry no place name. A text made only of fillers and ONE place is
# answered by the fast path.
_FILLER_EXACT = frozenset(
    {
        "where",
        "is",
        "the",
        "an",
        "to",
        "me",
        "how",
        "do",
        "i",
        "can",
        "please",
        "find",
        "show",
        "take",
        "go",
        "get",
        "in",
        "at",
        "of",
        "my",
        "nasil",
        "lutfen",
        "acaba",
        "bul",
        "goster",
        "bana",
        "beni",
        "icin",
        "ne",
        # Turkish endings that stay behind after an apostrophe ("D232'ye" -> "d232 ye").
        # NOT "a" and "e": they are also the block letters A and E ("a 204").
        "ye",
        "ya",
        "de",
        "da",
        "te",
        "ta",
        "den",
        "dan",
        "ten",
        "tan",
    }
)

# Words that ask about a place but are not part of a NAME. Only used when the words left over
# are guessed to be a name (rules._leftover); NOT part of the fast-path fillers, because
# "D232 hangi katta" must not be a bare room code.
_NAME_NOISE = frozenset(
    {
        "ofis",
        "ofisi",
        "office",
        "oda",
        "odasi",
        "odasinda",
        "room",
        "hangi",
        "which",
        "what",
        "floor",
        "building",
        "block",
        "blok",
        "blokta",
        "bina",
        "binada",
        "katta",
        "konum",
        "location",
        "until",
        "till",
        "kadar",
        "looking",
        "ariyorum",
        "aramak",
    }
)

# Language guess: a few very common words. Not a language detector, only a hint.
_TR_WORDS = frozenset(
    {
        "nerede",
        "nerde",
        "neresi",
        "nasil",
        "giderim",
        "gidebilirim",
        "git",
        "kacta",
        "kaca",
        "hoca",
        "hocanin",
        "odasi",
        "ofisi",
        "bana",
        "beni",
        "lutfen",
        "acik",
        "kapali",
        "yakin",
        "kat",
        "katta",
        "hangi",
        "var",
        "mi",
        "mu",
        "gotur",
        "acilir",
        "kapanir",
        "icin",
        "bir",
    }
)
_EN_WORDS = frozenset(
    {
        "where",
        "is",
        "the",
        "how",
        "do",
        "i",
        "to",
        "me",
        "take",
        "get",
        "open",
        "close",
        "nearest",
        "closest",
        "floor",
        "which",
        "what",
        "time",
        "does",
        "office",
        "room",
        "please",
        "route",
        "go",
        "my",
        "on",
        "at",
        "of",
        "are",
        "there",
    }
)
_TR_LETTERS = frozenset("çğıöşüÇĞİÖŞÜ")


def _hit(tokens: Iterable[str], exact: frozenset[str], prefix: tuple[str, ...]) -> bool:
    return any(t in exact or t.startswith(prefix) for t in tokens)


def has_nav_cue(tokens: list[str]) -> bool:
    return _hit(tokens, _NAV_EXACT, _NAV_PREFIX)


def has_where_cue(tokens: list[str]) -> bool:
    return _hit(tokens, _WHERE_EXACT, _WHERE_PREFIX)


def has_info_cue(tokens: list[str]) -> bool:
    if "hangi" in tokens and any(t.startswith("kat") for t in tokens):  # "hangi katta?"
        return True
    if "hangi" in tokens and any(t.startswith(("blok", "bina")) for t in tokens):  # "hangi blokta"
        return True
    if {"which", "what"} & set(tokens) and {"floor", "building", "block"} & set(tokens):
        return True
    return _hit(tokens, _INFO_EXACT, _INFO_PREFIX)


def has_hours_cue(tokens: list[str]) -> bool:
    return _hit(tokens, _HOURS_EXACT, _HOURS_PREFIX)


def has_person_cue(tokens: list[str]) -> bool:
    return _hit(tokens, _PERSON_EXACT, _PERSON_PREFIX)


def has_nearest_cue(tokens: list[str]) -> bool:
    return _hit(tokens, _NEAREST_EXACT, _NEAREST_PREFIX)


def wants_accessible(tokens: list[str]) -> bool:
    return _hit(tokens, _ACCESSIBLE_EXACT, _ACCESSIBLE_PREFIX)


def facility_type(tokens: list[str]) -> str | None:
    """The database type a word like "tuvalet" or "toilet" stands for, else None."""
    for db_type, exact, prefix, _stems in _FACILITY_WORDS:
        if _hit(tokens, exact, prefix):
            return db_type
    return None


def facility_stems(tokens: list[str]) -> tuple[str, ...]:
    """Name stems for kinds of place that share the type "facility" ("mescit", "cafeteria")."""
    for _db_type, exact, prefix, stems in _FACILITY_WORDS:
        if stems and _hit(tokens, exact, prefix):
            return stems
    return ()


# "kütüphane değil yemekhane nerede": the place BEFORE "değil" is the one the user does not
# want. One or two words, "değil" (also "değilde", "değil de"), then something that is not
# the question "mi/mı/mu/mü" ("bu D232 değil mi?" asks about D232 and drops nothing).
_NEGATED = re.compile(
    r"(?<![^\W\d_])(?:[^\W\d_][\w'-]*\s+){1,2}?değil(?:de)?(?:\s+de)?[,;]?\s+"
    r"(?!m[iıuüİI](?:y?d[iıuüİI]|ymi[sşŞ]|d[iıuüİI]r|y?[iıİI]m|y?[iıİI]z|s[iıİI]n(?:[iıİI]z)?)?\b)"
    r"(?=\S)",
    re.IGNORECASE,
)


def drop_negated(text: str) -> str:
    """Remove "X değil" from "X değil Y": the user says X is NOT what they mean.

    >>> drop_negated("kütüphane değil yemekhane nerede")
    'yemekhane nerede'
    >>> drop_negated("bu D232 değil mi?")
    'bu D232 değil mi?'
    """
    return _NEGATED.sub("", text, count=1) or text


# Questions about the university calendar are not about a place. "kayıt ne zaman" means
# course registration, even if some room has "kayıt" in its name (a recording studio).
_REGISTRATION = ("kayit", "kaydi", "registration", "enrol")
_CALENDAR = ("zaman", "tarih", "basl", "bitis", "when", "deadline", "date", "ders")
_STUDIO = ("studyo", "studio")


def is_calendar_question(tokens: list[str]) -> bool:
    """ "kayıt ne zaman", "when is registration": a date question, not a place."""
    return (
        any(t.startswith(_REGISTRATION) for t in tokens)
        and any(t.startswith(_CALENDAR) for t in tokens)
        and not any(t.startswith(_STUDIO) for t in tokens)
    )


def is_name_noise(token: str) -> bool:
    return is_filler(token) or token in _NAME_NOISE


def is_filler(token: str) -> bool:
    return (
        token in _FILLER_EXACT or token.startswith(_NAV_PREFIX) or token.startswith(_WHERE_PREFIX)
    )


_BLOCK_AFTER = re.compile(r"(?<![a-z0-9])([a-hkr]) ?(?:blok|block)")  # "d blok", "d block"
_BLOCK_BEFORE = re.compile(r"(?<![a-z0-9])(?:blok|block) ([a-hkr])(?![a-z0-9])")  # "block d"
_FLOOR_NUMBER = (
    re.compile(r"(?<![a-z0-9])(\d) ?(?:st |nd |rd |th )?(?:kat|floor)"),  # "2 kat", "2nd floor"
    re.compile(r"(?<![a-z0-9])(?:floor|kat) (\d)(?![a-z0-9])"),  # "floor 2", "kat 2"
)
_FLOOR_WORDS = (
    (("zemin", "ground"), 0),
    (("bodrum", "basement"), -1),
)


def building_of(text: str) -> str | None:
    """Block letter in "D blok", "D Block", "block D" ("a block" is an article, skipped)."""
    folded = fold_tr(text)
    for pattern in (_BLOCK_AFTER, _BLOCK_BEFORE):
        for match in pattern.finditer(folded):
            letter = match.group(1)
            if letter == "a" and pattern is _BLOCK_AFTER and "a block" in folded:
                continue
            return letter.upper()
    return None


def floor_of(text: str) -> int | None:
    """Floor number from "2. kat", "floor 2", "2nd floor", "zemin kat", "basement"."""
    folded = fold_tr(text)
    for pattern in _FLOOR_NUMBER:
        match = pattern.search(folded)
        if match:
            return int(match.group(1))
    tokens = folded.split()
    for words, value in _FLOOR_WORDS:
        if any(t.startswith(words) for t in tokens):
            return value
    return None


def detect_language(text: str, hint: str | None = None) -> Language:
    """ "tr" / "en" from Turkish letters and common words; otherwise the hint, else unknown."""
    if any(ch in _TR_LETTERS for ch in text):
        return "tr"
    tokens = fold_tr(text).split()
    tr = sum(
        1
        for t in tokens
        if t in _TR_WORDS or t.startswith((*_WHERE_PREFIX, *_NAV_PREFIX, *_HOURS_PREFIX))
    )
    en = sum(1 for t in tokens if t in _EN_WORDS)
    if tr > en:
        return "tr"
    if en > tr:
        return "en"
    return "tr" if hint == "tr" else "en" if hint == "en" else "unknown"
