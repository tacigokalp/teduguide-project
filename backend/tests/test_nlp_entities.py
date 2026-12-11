"""C-06: the other fields of ParsedQuery (LLD 3.3.2) and the async interface."""

import pytest

from app.nlp.fastpath import FastPathParser
from app.nlp.parsed import Intent
from app.nlp.rules import RuleIntentParser
from tests.nlp_data import build_index

index = build_index()
fast = FastPathParser(index)
rules = RuleIntentParser(index)


# "Nearest toilet" / "en yakın kafeterya" = navigate with facility_type set (LLD 3.3.2).
@pytest.mark.parametrize(
    "text",
    ["nearest toilet", "en yakın tuvalet", "tuvalet nerede", "where is the restroom", "closest wc"],
)
def test_toilet_is_a_type_not_a_room(text):
    result = rules.parse_sync(text)
    assert result.intent is Intent.NAVIGATE, text
    assert result.entities.facility_type == "wc"  # the database type of a toilet
    assert result.entities.room is None


@pytest.mark.parametrize(
    "text", ["en yakın kafeterya", "nearest cafeteria", "yakınımdaki kafeterya"]
)
def test_nearest_leaves_the_choice_to_the_resolver(text):
    result = rules.parse_sync(text)
    assert result.intent is Intent.NAVIGATE
    assert result.entities.room is None  # no single place was asked for
    assert set(result.room_candidates) == {"G-CAF", "D-CAF"}


@pytest.mark.parametrize("text", ["en yakın mescit", "nearest prayer room", "mescit nerede"])
def test_prayer_rooms_are_found_by_name_stem(text):
    result = rules.parse_sync(text)
    assert result.intent is Intent.NAVIGATE
    assert {"A-B008", "A-B009", "D-IBD0"} <= set(result.room_candidates)


@pytest.mark.parametrize(
    "text, expected",
    [
        ("engelli tuvaleti nerede", True),
        ("accessible toilet", True),
        ("wheelchair route to D232", True),
        ("tekerlekli sandalye ile D232", True),
        ("D232 nerede", False),
    ],
)
def test_wants_accessible(text, expected):
    assert rules.parse_sync(text).wants_accessible is expected


@pytest.mark.parametrize(
    "text, floor, building",
    [
        ("D blokta 2. kattaki tuvalet", 2, "D"),
        ("toilet on floor 1 block D", 1, "D"),
        ("2nd floor restroom", 2, None),
        ("zemin kat tuvalet", 0, None),
        ("basement prayer room", -1, None),
        ("A blok mescit", None, "A"),
        ("D232 nerede", None, None),  # the room number is not a floor
        ("I need a block of time", None, None),  # "a block" is an article
    ],
)
def test_floor_and_building(text, floor, building):
    result = rules.parse_sync(text)
    assert (result.entities.floor, result.entities.building) == (floor, building), text


@pytest.mark.parametrize(
    "text, language",
    [
        ("D232 nerede", "tr"),
        ("D232'ye gitmek istiyorum", "tr"),
        ("yüzme havuzu", "tr"),
        ("where is D232", "en"),
        ("how do I get to the library", "en"),
        ("D232", "unknown"),
    ],
)
def test_language(text, language):
    assert rules.parse_sync(text).language == language


def test_language_hint_is_used_only_when_the_text_does_not_say():
    assert rules.parse_sync("D232", lang_hint="tr").language == "tr"
    assert rules.parse_sync("where is D232", lang_hint="tr").language == "en"


def test_confidence_is_between_0_and_1_and_zero_for_unknown():
    assert fast.parse_sync("D232").confidence == 1.0  # exact match
    assert rules.parse_sync("merhaba").confidence == 0.0
    sure = rules.parse_sync("D232 hangi katta").confidence
    ambiguous = rules.parse_sync("kafeterya nerede").confidence
    assert 0.0 < ambiguous < sure <= 1.0


def test_long_names_are_found():
    result = rules.parse_sync("where is Faculty of Arts & Sciences Dean's Office")
    assert result.room_candidates == ("A-DEAN",)


def test_two_letter_surname_needs_a_person_word():
    assert rules.parse_sync("ar hocanın odası").entities.person == "Ece Ar"
    assert rules.parse_sync("Ece Ar").entities.person == "Ece Ar"
    assert rules.parse_sync("ar").entities.person is None  # "ar" alone is not enough
    assert rules.parse_sync("library nerede").entities.person is None


async def test_async_interface_of_the_chain():
    assert (await fast.parse("D232 nerede")).entities.room == "D232"
    assert await fast.parse("merhaba") is None  # None = ask the next parser
    result = await rules.parse("merhaba", lang_hint="tr")
    assert result.intent is Intent.UNKNOWN  # the rules never return None
    assert fast.timeout_s == rules.timeout_s == 0.05  # LLD 3.3.2: 50 ms each


# Taci's request on PR #10: "office hours of X" is QUERY_HOURS and keeps the person.
@pytest.mark.parametrize(
    "text",
    [
        "office hours of demirtas",
        "demirtas hocanın ofis saatleri",
        "prof demirtas kaçta odasında",
        "when is prof demirtas open",
    ],
)
def test_office_hours_keep_the_person(text):
    result = rules.parse_sync(text)
    assert result.intent is Intent.QUERY_HOURS, text
    assert result.entities.person == "Aylin Demirtaş"
    assert result.entities.room == "D203"  # her office, from the person record


def test_hours_of_a_place_have_no_person():
    result = rules.parse_sync("d203 office hours")
    assert result.intent is Intent.QUERY_HOURS
    assert result.entities.room == "D203"
    assert result.entities.person is None


def test_a_named_place_wins_over_the_office_of_the_person():
    result = rules.parse_sync("demirtas hoca d232 kaçta açılır")
    assert result.intent is Intent.QUERY_HOURS
    assert (result.entities.room, result.entities.person) == ("D232", "Aylin Demirtaş")


def test_without_hours_words_a_person_is_still_find_person():
    assert rules.parse_sync("demirtas hocanın odası").intent is Intent.FIND_PERSON
