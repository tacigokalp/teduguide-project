"""Room codes that differ only in their hyphens are different places.

The real D block has "D013" (an office) and "D0-13" (the cafeteria), "D2-7" (floor 2) and
"D-2-7" (two floors below ground), "D210" and "D2-10". Ignoring the hyphen answered
"yemekhane nerede" with an office, marked as verified.
"""

import pytest

from app.db.seed import REAL_SEED_FILE, load_seed
from app.nlp.index import CampusIndex, LocationRecord
from app.nlp.normalizer import code_key
from app.nlp.service import NlpService

# code, type, name, floor: made to collide the way the real ones do
PLACES = [
    ("D013", "office", "Office Number D013", 0),
    ("D0-13", "facility", "Cafeteria", 0),
    ("D2-7", "office", "Dean Office", 2),
    ("D-2-7", "facility", "Storage", -2),
    ("D210", "office", "Office Number D210", 2),
    ("D2-10", "wc", "Man Restroom", 2),
    ("D-2-10", "facility", "Archive", -2),
]


def chain(places) -> NlpService:
    records = [
        LocationRecord(code=c, type=t, name=n, floor=f, id=i, building="D", x=float(i), y=0.0)
        for i, (c, t, n, f) in enumerate(places, start=1)
    ]
    return NlpService(CampusIndex(records, []))


SERVICE = chain(PLACES)


def codes(service: NlpService, text: str) -> list[str]:
    return [r.code for r in service.answer(text).response.results]


@pytest.mark.parametrize("code", [p[0] for p in PLACES])
@pytest.mark.parametrize("sentence", ["{}", "{} nerede", "where is {}?", "{}'e nasıl giderim"])
def test_each_code_finds_its_own_place(code, sentence):
    for typed in (code, code.lower()):
        assert codes(SERVICE, sentence.format(typed)) == [code]


@pytest.mark.parametrize(
    ("text", "code"),
    [("cafeteria nerede", "D0-13"), ("archive nerede", "D-2-10"), ("d0 13", "D0-13")],
)
def test_a_name_or_a_spaced_code_finds_the_right_place(text, code):
    assert codes(SERVICE, text) == [code]


def test_the_usual_spellings_still_give_one_key():
    assert code_key("A-B013") == code_key("AB013") == code_key("a b013")
    assert code_key("D-232") == code_key("D 232") == code_key("d232")
    assert len({code_key(p[0]) for p in PLACES}) == len(PLACES)


def test_every_code_of_the_real_d_block_finds_itself():
    seed = load_seed(REAL_SEED_FILE)
    places = [(x["code"], x["type"], x["name"], x["level"]) for x in seed["locations"]]
    service = chain(places)
    wrong = [
        (sentence.format(code), got)
        for code, *_ in places
        for sentence in ("{}", "{} nerede", "where is {}?")
        if (got := codes(service, sentence.format(code))) != [code]
    ]
    assert not wrong, f"{len(wrong)} wrong answers, first: {wrong[:5]}"
