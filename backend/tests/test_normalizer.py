import pytest

from app.core.text import fold_tr
from app.nlp.normalizer import extract_room_codes, normalize_room_code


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


@pytest.mark.parametrize(
    "raw",
    [
        "",
        "   ",
        "d23",  # two digits
        "D2320",  # four digits
        "i232",  # I is not a block
        "z232",  # Z is not a block
        "where is d232",  # a sentence, not a code
        "D-WC0",  # odd code: handled by the folded code index, not here
        "A-B013",  # odd code: must NOT become B013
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
        ("capin hocanin odasi", []),
        ("", []),
    ],
)
def test_extract_room_codes(text, expected):
    assert extract_room_codes(text) == expected


@pytest.mark.parametrize("text", ["ad232", "d2320 nerede", "kod x1d232"])
def test_extract_ignores_codes_inside_longer_words(text):
    assert extract_room_codes(text) == []


def test_extract_does_not_cut_odd_codes():
    # "A-B013" is an odd code; the tail "B013" must not be returned as a room.
    assert extract_room_codes("A-B013 nerede") == []


def test_extract_is_only_a_candidate_list():
    # Known and accepted: English text can look like a code. EntityResolver (C-09)
    # drops candidates that are not in the database. This test pins the behaviour.
    assert extract_room_codes("I need a 100 students") == ["A100"]


def test_odd_codes_go_through_the_folded_index():
    assert fold_tr("D-WC0") == "d wc0"
    assert fold_tr("A-B013") == "a b013"
