"""Room-code normaliser (step C-02, test UT-NLP-001).

Users write the same room in many ways: "D232", "d 232.", "D-232", "d232'de".
Everything in the NLP chain (fast path, rule parser, resolver) needs ONE form,
so this module turns all of them into "D232".

Codes that do not look like <block letter><3 digits> (for example "D-WC0" or
"A-B013") are NOT handled here. They are found through the folded code index
built with fold_tr (see Project.md, C4): fold_tr("D-WC0") == "d wc0".
"""

import re

from app.core.text import fold_tr

# Block letters of the campus: A-H, K and R (Rectorate), see Project.md C3.
_BLOCKS = "a-hkr"

# The whole text is one room code. Works on text that went through fold_tr,
# which is already lower case and has no punctuation ("D-232." -> "d 232").
_WHOLE = re.compile(rf"([{_BLOCKS}]) ?(\d{{3}})")

# A room code somewhere inside a sentence.
#  - (?<![a-z0-9_]) : "ad232" is not a code (the letter is part of a longer word)
#  - (?!\d)         : "d2320" is not a code, but "d232ye" (Turkish suffix) is
_INSIDE = re.compile(rf"(?<![a-z0-9_])([{_BLOCKS}]) ?(\d{{3}})(?!\d)")

# "a b013": the matched "b013" is the tail of an odd code like "A-B013".
_SINGLE_LETTER_BEFORE = re.compile(r"(?:^|\s)[a-z]\s$")


def _canonical(letter: str, digits: str) -> str:
    return f"{letter.upper()}{digits}"


def normalize_room_code(text: str) -> str | None:
    """Return the canonical code if the WHOLE text is a room code, else None.

    >>> normalize_room_code("d 232.")
    'D232'
    >>> normalize_room_code("where is d232") is None
    True
    """
    match = _WHOLE.fullmatch(fold_tr(text))
    if match is None:
        return None
    return _canonical(match.group(1), match.group(2))


def extract_room_codes(text: str) -> list[str]:
    """Return the canonical codes found inside a sentence, in order, no duplicates.

    This only produces CANDIDATES. English text such as "I need a 100 students"
    gives ["A100"]; the caller must check every candidate against the database
    (EntityResolver, step C-09) before using it.
    """
    folded = fold_tr(text)
    found: list[str] = []
    for match in _INSIDE.finditer(folded):
        if _SINGLE_LETTER_BEFORE.search(folded[: match.start()]):
            continue
        code = _canonical(match.group(1), match.group(2))
        if code not in found:
            found.append(code)
    return found
