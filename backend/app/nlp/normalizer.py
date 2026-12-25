"""Room-code normaliser (step C-02, test UT-NLP-001).

Users write the same room in many ways: "D232", "d 232.", "D-232", "d232'de".
Everything in the NLP chain (fast path, rule parser, resolver) needs ONE form,
so this module turns all of them into one canonical code such as "D232".

Supported shapes (block letter = A-H, K, R):
  - <block><3 digits>      D232, A000
  - <block>B<3 digits>     DB014, CB012 (basement rooms), also written "A-B013"

Canonical form: upper case, no spaces, no hyphen ("A-B013" -> "AB013").
The database may store such a code with a hyphen ("A-B013"); always compare
through code_key(), which gives the same key for both spellings.

Dashed codes (D0-13, D2-7, D-2-7) are different places from D013, D27 and D2-7: there the
hyphens carry meaning (floor, then number; "D-2" is two floors below ground). code_key()
keeps them apart with "_", the only separator fold_tr() leaves in place.

Codes with another shape (D-WC0, R-A006, B000B, C-SPORT) are NOT handled by the
regex. They are found through the folded code index: code_key("D-WC0") == "dwc0".
"""

import re

from app.core.text import fold_tr

# Block letters of the campus: A-H, K and R (Rectorate), see Project.md C3.
_BLOCKS = "a-hkr"

# <block> [B for basement] <3 digits>, on text that went through fold_tr
# (lower case, no punctuation: "D-B014." -> "d b014").
_SHAPE = rf"([{_BLOCKS}])(?: ?(b))? ?(\d{{3}})"

# The whole text is one room code.
_WHOLE = re.compile(_SHAPE)

# A room code somewhere inside a sentence.
#  - (?<![a-z0-9_]) : "ad232" is not a code (the letter is part of a longer word)
#  - (?!\d)         : "d2320" is not a code, but "d232ye" (Turkish suffix) is
_INSIDE = re.compile(rf"(?<![a-z0-9_]){_SHAPE}(?!\d)")

# <block> [- = below ground] <floor digit> (hyphen or space) <number>, on the raw text.
_DASHED = re.compile(
    rf"(?<![^\W_])([{_BLOCKS}])(-?)(\d)[- ](\d{{1,3}}(?:\.\d)?)(?!\d)", re.IGNORECASE
)


def _dashed_key(match: re.Match[str]) -> str:
    letter, below, floor, number = match.groups()
    parts = [letter.lower(), *([""] if below else []), floor, number.replace(".", "_")]
    if not below:
        parts[:2] = [parts[0] + parts[1]]  # "d0_13"; below ground stays "d__2_7"
    return "_".join(parts) + " "


def dashed_codes(text: str) -> list[tuple[re.Match[str], str]]:
    """Every dashed code written in the text, with its key."""
    return [(m, _dashed_key(m).strip()) for m in _DASHED.finditer(text)]


def _canonical(letter: str, basement: str | None, digits: str) -> str:
    return f"{letter.upper()}{'B' if basement else ''}{digits}"


def code_key(text: str) -> str:
    """Spelling-independent key for comparing codes: folded, without spaces.

    >>> code_key("A-B013") == code_key("AB013") == code_key("a b013")
    True
    """
    return fold_tr(_DASHED.sub(_dashed_key, text)).replace(" ", "")


def normalize_room_code(text: str) -> str | None:
    """Return the canonical code if the WHOLE text is a room code, else None.

    >>> normalize_room_code("d 232.")
    'D232'
    >>> normalize_room_code("db-014")
    'DB014'
    >>> normalize_room_code("where is d232") is None
    True
    """
    match = _WHOLE.fullmatch(fold_tr(text))
    if match is None:
        return None
    return _canonical(*match.groups())


def extract_room_codes(text: str) -> list[str]:
    """Return the canonical codes found inside a sentence, in order, no duplicates.

    This only produces CANDIDATES. English text such as "I need a 100 students"
    gives ["A100"]; the caller must check every candidate against the database
    (EntityResolver, step C-09) before using it.
    """
    found: list[str] = []
    for match in _INSIDE.finditer(fold_tr(text)):
        code = _canonical(*match.groups())
        if code not in found:
            found.append(code)
    return found
