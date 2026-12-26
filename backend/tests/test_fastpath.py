import pytest

from app.nlp.fastpath import FastPathParser
from app.nlp.parsed import Intent
from tests.nlp_data import build_index

fast = FastPathParser(build_index())


# UT-NLP-002: the fast path answers without network, database or language model.
@pytest.mark.parametrize(
    "text, intent, room",
    [
        ("D232", Intent.NAVIGATE, "D232"),
        ("d 232", Intent.NAVIGATE, "D232"),
        ("D-232.", Intent.NAVIGATE, "D232"),
        ("D232 nerede?", Intent.NAVIGATE, "D232"),
        ("where is d 232", Intent.NAVIGATE, "D232"),
        ("Where is D232?", Intent.NAVIGATE, "D232"),
        ("d232'ye nasıl giderim", Intent.NAVIGATE, "D232"),
        ("take me to d232", Intent.NAVIGATE, "D232"),
        ("D232'ye git", Intent.NAVIGATE, "D232"),
        ("d-wc0", Intent.NAVIGATE, "D-WC0"),
        ("d wc0 nerede", Intent.NAVIGATE, "D-WC0"),
        ("DB014 nerede", Intent.NAVIGATE, "DB014"),
        ("a b013", Intent.NAVIGATE, "A-B013"),
        ("yüzme havuzu", Intent.NAVIGATE, "E-POOL"),
        ("yüzme havuzu nerede", Intent.NAVIGATE, "E-POOL"),
        ("yuzme havuzuna nasil giderim", Intent.NAVIGATE, "E-POOL"),
        ("Swimming Pool", Intent.NAVIGATE, "E-POOL"),
        ("kütüphane nerede?", Intent.NAVIGATE, "B-Library"),
        ("KÜTÜPHANE", Intent.NAVIGATE, "B-Library"),
        ("where is the library", Intent.NAVIGATE, "B-Library"),
        ("İbadethane", Intent.NAVIGATE, "D-IBD0"),
    ],
)
def test_fastpath_places(text, intent, room):
    result = fast.parse_sync(text)
    assert result is not None, text
    assert result.intent is intent
    assert result.entities.room == room
    assert result.parsed_by == "fastpath"
    assert result.room_candidates == (room,)


def test_fastpath_exact_person_name():
    result = fast.parse_sync("Aylin Demirtaş")
    assert result is not None
    assert result.intent is Intent.FIND_PERSON
    assert result.entities.person == "Aylin Demirtaş"
    assert result.entities.room == "D203"


@pytest.mark.parametrize(
    "text",
    [
        "",
        "   ",
        "nerede",  # only filler
        "D232 kaçta açılır",  # not only a place: the rules decide
        "demirtas hocanin odasi",  # a person by surname: the rules decide
        "demirtas",
        "merhaba",
        "D999",  # looks like a code but is not in the index
        "kafeterya",  # two places have this name: ambiguous, the rules decide
        "I need a 100 students",
    ],
)
def test_fastpath_says_not_my_job(text):
    assert fast.parse_sync(text) is None
