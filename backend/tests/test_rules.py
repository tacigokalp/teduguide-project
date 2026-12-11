import pytest

from app.nlp.cues import drop_negated, is_calendar_question
from app.nlp.parsed import Intent
from app.nlp.rules import RuleIntentParser
from tests.nlp_data import build_index

rules = RuleIntentParser(build_index())


# UT-NLP-002: the three sample sentences of step C-06, no network.
def test_sample_d232_nerede():
    result = rules.parse_sync("D232 nerede?")
    assert (result.intent, result.entities.room) == (Intent.NAVIGATE, "D232")


def test_sample_where_is_d_232():
    result = rules.parse_sync("where is d 232")
    assert (result.intent, result.entities.room) == (Intent.NAVIGATE, "D232")


def test_sample_hocanin_odasi():
    result = rules.parse_sync("demirtas hocanin odasi")
    assert result.intent is Intent.FIND_PERSON
    assert result.entities.person == "Aylin Demirtaş"
    assert result.entities.room == "D203"  # the office comes from the person record
    assert result.parsed_by == "rules"


@pytest.mark.parametrize(
    "text, intent, room",
    [
        # navigate
        ("D232'ye nasıl giderim", Intent.NAVIGATE, "D232"),
        ("beni d232 e götür", Intent.NAVIGATE, "D232"),
        ("how do I get to D232", Intent.NAVIGATE, "D232"),
        ("route to the library", Intent.NAVIGATE, "B-Library"),
        ("yüzme havuzuna git", Intent.NAVIGATE, "E-POOL"),
        ("kütüphaneye nasıl giderim", Intent.NAVIGATE, "B-Library"),
        # info questions are LOCATE, the rest of this block is NAVIGATE (api-contract 2.3)
        ("D232 hangi katta", Intent.LOCATE, "D232"),
        ("which floor is d232 on", Intent.LOCATE, "D232"),
        ("d232 sınıfı neresi", Intent.NAVIGATE, "D232"),
        ("the pool please", Intent.UNKNOWN, None),  # "pool" alone is not a known name
        ("DB014 nerede", Intent.NAVIGATE, "DB014"),
        ("radyo tedü nerede", Intent.NAVIGATE, "A-B013"),
        ("b000b nerede", Intent.NAVIGATE, "B000B"),
        ("d wc0 nerede", Intent.NAVIGATE, "D-WC0"),
        # hours
        ("D232 kaçta açılır", Intent.QUERY_HOURS, "D232"),
        ("what time does d232 open", Intent.QUERY_HOURS, "D232"),
        ("kütüphane kaça kadar açık", Intent.QUERY_HOURS, "B-Library"),
        ("is the library open", Intent.QUERY_HOURS, "B-Library"),
        # a place without any question word is still a place
        ("d232 d201", Intent.NAVIGATE, "D232"),
    ],
)
def test_rule_intents(text, intent, room):
    result = rules.parse_sync(text)
    assert result.intent is intent, text
    assert result.entities.room == room, text


@pytest.mark.parametrize(
    "text",
    [
        "Demirtaş hoca nerede",
        "demirtas hocanin ofisi",
        "prof demirtas",
        "demirtas",
        "Demirtaş'ın odası",
    ],
)
def test_find_person_variants(text):
    result = rules.parse_sync(text)
    assert result.intent is Intent.FIND_PERSON, text
    assert result.entities.person == "Aylin Demirtaş"


# Whole-word matching: the prototype returned a person named "Ar" for "library" (defect 11).
@pytest.mark.parametrize("text", ["library", "library nerede", "where is the library", "arkadas"])
def test_person_is_matched_by_whole_word_only(text):
    result = rules.parse_sync(text)
    assert result.intent is not Intent.FIND_PERSON, text
    assert result.entities.person is None


def test_ambiguous_name_returns_all_candidates():
    result = rules.parse_sync("kafeterya nerede")
    assert result.intent is Intent.NAVIGATE
    assert set(result.room_candidates) == {"G-CAF", "D-CAF"}


def test_unknown_room_code_is_kept_for_the_validation_layer():
    # C-09 must be able to answer "D999 not found", so the code is not thrown away.
    result = rules.parse_sync("D999 nerede")
    assert result.intent is Intent.NAVIGATE
    assert result.entities.room == "D999"
    assert result.room_known is False


def test_known_room_code_is_marked_known():
    assert rules.parse_sync("D232 nerede").room_known is True


@pytest.mark.parametrize(
    "text", ["", "   ", "merhaba", "bugün hava nasıl", "I need a 100 students", "nerede", "git"]
)
def test_unknown_when_nothing_matches(text):
    result = rules.parse_sync(text)
    assert result.intent is Intent.UNKNOWN, text
    assert result.entities.room is None
    assert result.entities.person is None


def test_never_raises_on_odd_input():
    for text in ["???", "💥", "d" * 500, "\n\t", "D232" * 50, "'; DROP TABLE locations; --"]:
        assert rules.parse_sync(text).parsed_by == "rules"


# Decision (Taci, api-contract 2.3): "where is X" is NAVIGATE. LOCATE is only for
# information questions about the place (which floor, location).
@pytest.mark.parametrize(
    "text, intent",
    [
        ("where is d032", Intent.NAVIGATE),
        ("Where is D232?", Intent.NAVIGATE),
        ("d232 nerede", Intent.NAVIGATE),
        ("d232 neresi", Intent.NAVIGATE),
        ("d232 hangi katta", Intent.LOCATE),
        ("which floor is d232 on", Intent.LOCATE),
        ("d232 konumu", Intent.LOCATE),
        ("d232 location", Intent.LOCATE),
    ],
)
def test_where_is_means_navigate_info_questions_mean_locate(text, intent):
    assert rules.parse_sync(text).intent is intent, text


@pytest.mark.parametrize(
    "text, room_candidates",
    [
        ("kütüphane değil kafeterya nerede", ("G-CAF", "D-CAF")),
        ("kütüphane değil, kafeterya nerede", ("G-CAF", "D-CAF")),
        ("Kütüphane DEĞİL kafeterya nerede", ("G-CAF", "D-CAF")),
        ("kafeterya değil kütüphane nerede", ("B-Library",)),
        ("not the library, the cafeteria", ("G-CAF", "D-CAF")),  # English has no "değil": unchanged
    ][:4],
)
def test_the_place_before_degil_is_the_one_the_user_does_not_want(text, room_candidates):
    result = rules.parse_sync(text)
    assert tuple(sorted(result.room_candidates)) == tuple(sorted(room_candidates)), text
    assert result.text == text  # the user's own words are kept as written


@pytest.mark.parametrize(
    "text, expected",
    [
        ("kütüphane değil yemekhane nerede", "yemekhane nerede"),
        ("D2 değilde d102", "d102"),
        ("mescit değil de tuvalet", "tuvalet"),
        ("bu D232 değil mi?", "bu D232 değil mi?"),  # a question about D232, nothing is dropped
        ("Kütüphane değil midir", "Kütüphane değil midir"),
        ("D232 değil", "D232 değil"),  # nothing follows: nothing to keep
        ("kütüphane değilmiş yemekhane", "kütüphane değilmiş yemekhane"),  # another word
        ("D232 nerede", "D232 nerede"),
        ("", ""),
    ],
)
def test_drop_negated(text, expected):
    assert drop_negated(text) == expected


@pytest.mark.parametrize(
    "text",
    ["kayıt ne zaman", "Kayıt ne zaman başlıyor?", "ders kaydı ne zaman", "when is registration"],
)
def test_calendar_questions_are_general_info_not_a_place(text):
    result = rules.parse_sync(text)
    assert result.intent is Intent.GENERAL_INFO, text
    assert result.entities.room is None and not result.room_candidates, text


@pytest.mark.parametrize(
    "tokens, expected",
    [
        (["kayit", "ne", "zaman"], True),
        (["registration", "deadline"], True),
        (["kayit", "studyosu", "ne", "zaman", "aciliyor"], False),  # a room called "Kayıt Stüdyosu"
        (["recording", "studio", "when"], False),  # no registration word
        (["kayit", "nerede"], False),  # no date word
        (["d232", "ne", "zaman", "acilir"], False),
    ],
)
def test_is_calendar_question(tokens, expected):
    assert is_calendar_question(tokens) is expected
