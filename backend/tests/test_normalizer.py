import pytest

from app.core.text import fold_tr
from app.nlp.normalizer import code_key, extract_room_codes, normalize_room_code


# UT-NLP-001: the spellings from step C-02 all become the same code.
@pytest.mark.parametrize(
    "raw",
    ["d 232.", "D-232", "d232", "D232", "D.232", "  d   232  ", "D 232", "d-232."],
)
def test_normalize_room_code_variants(raw):
    assert normalize_room_code(raw) == "D232"


@pytest.mark.parametrize(
    "raw, expected",
    [("k 101", "K101"), ("R-001", "R001"), ("g100", "G100"), ("H-004", "H004"), ("a 204", "A204")],
)
def test_normalize_other_blocks(raw, expected):
    assert normalize_room_code(raw) == expected


# Basement codes: block letter + B + 3 digits (DB014, CB012, A-B013). Review by Taci.
@pytest.mark.parametrize(
    "raw, expected",
    [
        ("DB014", "DB014"),
        ("db014", "DB014"),
        ("D-B014", "DB014"),
        ("d b014", "DB014"),
        ("db 014", "DB014"),
        ("DB-014.", "DB014"),
        ("CB012", "CB012"),
        ("cb 012", "CB012"),
        ("A-B013", "AB013"),
        ("A-B008", "AB008"),
    ],
)
def test_normalize_basement_codes(raw, expected):
    assert normalize_room_code(raw) == expected


@pytest.mark.parametrize(
    "raw",
    [
        "",
        "   ",
        "d23",  # two digits
        "D2320",  # four digits
        "DB0140",  # four digits after B
        "i232",  # I is not a block
        "z232",  # Z is not a block
        "zb014",  # Z is not a block
        "where is d232",  # a sentence, not a code
        "D-WC0",  # odd code: handled by the folded code index, not here
        "R-A006",  # odd code (second letter is not B)
        "d_232",
    ],
)
def test_normalize_rejects_non_codes(raw):
    assert normalize_room_code(raw) is None


# UT-NLP-001: Turkish pairs from step C-02 (folding is what makes them equal).
@pytest.mark.parametrize(
    "a, b",
    [
        ("Çapın", "capin"),
        ("CAPIN", "capin"),
        ("İbadethane", "ibadethane"),
        ("Kütüphane", "kutuphane"),
    ],
)
def test_turkish_pairs_fold_equal(a, b):
    assert fold_tr(a) == fold_tr(b)


def test_capital_dotted_i_inside_a_code_sentence():
    # Turkish keyboard, caps lock on: "D232 NEREDE" must still work.
    assert extract_room_codes("D232 NEREDE?") == ["D232"]


@pytest.mark.parametrize(
    "text, expected",
    [
        ("where is d 232", ["D232"]),
        ("D232 nerede?", ["D232"]),
        ("d232'de ders var", ["D232"]),
        ("d232ye nasıl giderim", ["D232"]),  # Turkish suffix without apostrophe
        ("D-232 ile D-224 arası", ["D232", "D224"]),
        ("d232 d232", ["D232"]),  # no duplicates
        ("DB014 nerede?", ["DB014"]),
        ("where is cb 012", ["CB012"]),
        ("A-B013 nerede", ["AB013"]),
        ("db014'e nasıl giderim", ["DB014"]),
        ("D232 ve DB014 arası", ["D232", "DB014"]),
        ("demirtas hocanin odasi", []),
        ("", []),
    ],
)
def test_extract_room_codes(text, expected):
    assert extract_room_codes(text) == expected


@pytest.mark.parametrize("text", ["ad232", "d2320 nerede", "kod x1d232", "xdb014"])
def test_extract_ignores_codes_inside_longer_words(text):
    assert extract_room_codes(text) == []


def test_extract_is_only_a_candidate_list():
    # Known and accepted: English text can look like a code. EntityResolver (C-09)
    # drops candidates that are not in the database. This test pins the behaviour.
    assert extract_room_codes("I need a 100 students") == ["A100"]


# code_key: one key for every spelling, so database codes and user text match.
@pytest.mark.parametrize(
    "a, b",
    [
        ("A-B013", "AB013"),
        ("A-B013", "a b013"),
        ("D-WC0", "d wc0"),
        ("D-WC0", "dwc0"),
        ("D232", "d 232."),
        ("B-Library", "b library"),
    ],
)
def test_code_key_is_spelling_independent(a, b):
    assert code_key(a) == code_key(b)


def test_code_key_matches_normalized_code():
    # The normaliser output and a hyphenated database code give the same key.
    assert code_key(normalize_room_code("a b013") or "") == code_key("A-B013")
