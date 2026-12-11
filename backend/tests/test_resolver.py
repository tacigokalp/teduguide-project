import pytest

from app.nlp.parsed import Entities, Intent, ParsedQuery
from app.nlp.resolver import EntityResolver, Origin
from app.nlp.rules import RuleIntentParser
from tests.campus_data import build_campus

campus = build_campus()
rules = RuleIntentParser(campus)
resolver = EntityResolver(campus)


def resolve(text: str, origin: Origin | None = None, accessible: bool = False):
    return resolver.resolve(rules.parse_sync(text), origin, accessible)


def codes(resolution) -> list[str]:
    return [loc.code for loc in resolution.locations]


# --------------------------------------------------------------------- rooms
@pytest.mark.parametrize("text", ["D232", "d 232", "d-232", "where is D232", "D232 nerede?"])
def test_exact_code_in_any_spelling(text):
    result = resolve(text)
    assert (result.kind, codes(result)) == ("exact", ["D232"])
    assert result.score == 1.0


def test_odd_codes_use_the_code_index():
    assert codes(resolve("a b013 nerede")) == ["A-B013"]
    assert codes(resolve("db014")) == ["DB014"]


@pytest.mark.parametrize("text", ["library", "Library", "kütüphane", "KÜTÜPHANE nerede"])
def test_exact_name_beats_longer_names_that_contain_it(text):
    # "Library Meeting Room" also has the word "library", but the full name is decisive.
    result = resolve(text)
    assert (result.kind, codes(result)) == ("exact", ["B-Library"])


@pytest.mark.parametrize(
    "typo, expected",
    [("libary", "B-Library"), ("kutuphne", "B-Library"), ("yuzme havzu", "E-POOL")],
)
def test_misspelled_names_are_still_found(typo, expected):
    result = resolver.resolve_room(typo)
    assert (result.kind, codes(result)) == ("exact", [expected])
    assert 0.88 <= result.score < 1.0  # a guess is never as sure as an exact match


def test_a_code_with_a_missing_digit_asks_which_one():
    result = resolve("d23 nerede")
    assert result.kind == "ambiguous"
    assert {"D232", "D203"} <= set(codes(result))
    assert len(result.locations) <= 3


def test_a_code_with_an_extra_digit_is_found():
    assert codes(resolver.resolve_room("d2323")) == ["D232"]


def test_a_room_that_does_not_exist_is_not_found_but_has_suggestions():
    result = resolve("D999 nerede")
    assert result.kind == "none"
    assert result.locations == []
    assert 0 < len(result.suggestions) <= 3
    assert "D999" not in [s.code for s in result.suggestions]


@pytest.mark.parametrize("text", ["", "   ", "???", "zzzzqqqq"])
def test_nonsense_is_none(text):
    assert resolver.resolve_room(text).kind == "none"


def test_two_places_with_one_name_are_ambiguous_and_ordered_by_distance():
    asked = rules.parse_sync("kafeterya nerede")
    nobody = resolver.resolve(asked)
    assert nobody.kind == "ambiguous" and codes(nobody) == ["D-CAF", "G-CAF"]  # by code
    near_g = resolver.resolve(asked, Origin(floor=0, x=14, y=12))
    assert codes(near_g) == ["G-CAF", "D-CAF"]  # the user stands next to G-CAF


def test_thresholds_are_settings_not_constants():
    strict = EntityResolver(campus, min_accept=0.95)
    typo = strict.resolve_room("libary")  # scores about 0.92: no longer sure enough
    assert typo.kind == "ambiguous" and codes(typo)[0] == "B-Library"
    strictest = EntityResolver(campus, min_accept=0.99, min_suggest=0.95)  # raise both together
    assert strictest.resolve_room("libary").kind == "none"


def test_at_most_three_options():
    result = resolver.resolve_room("classroom")
    assert result.kind == "ambiguous" and len(result.locations) == 3


def test_unknown_and_general_info_resolve_to_nothing():
    for intent in (Intent.UNKNOWN, Intent.GENERAL_INFO):
        parsed = ParsedQuery(
            intent=intent, entities=Entities(room="D232"), parsed_by="llm", text="x"
        )
        assert resolver.resolve(parsed).kind == "none"


# -------------------------------------------------------------------- people
def test_person_by_surname_and_office():
    result = resolve("demirtas hocanın odası")
    assert result.kind == "exact"
    assert [p.full_name for p in result.people] == ["Aylin Demirtaş"]
    assert codes(result) == ["D203"]  # the office comes from the person's record


@pytest.mark.parametrize("name", ["Aylin Demirtaş", "Demirtaş", "prof demirtas", "DEMIRTAS"])
def test_person_name_variants(name):
    assert [p.full_name for p in resolver.resolve_person(name).people] == ["Aylin Demirtaş"]


def test_misspelled_surname():
    result = resolver.resolve_person("demirtash")
    assert result.kind == "exact" and result.people[0].full_name == "Aylin Demirtaş"


def test_two_people_with_one_surname_are_ambiguous():
    result = resolver.resolve_person("kaya")
    assert result.kind == "ambiguous"
    assert [p.full_name for p in result.people] == ["Mert Kaya", "Selin Kaya"]
    assert resolver.resolve_person("mert kaya").kind == "exact"


def test_person_without_an_office_is_found_with_no_room():
    result = resolver.resolve_person("Ece Ar")
    assert result.kind == "exact" and result.locations == []


@pytest.mark.parametrize("word", ["library", "libr", "ary", "arkadaş", "kütüphane"])
def test_a_person_is_matched_by_whole_words_never_by_pieces(word):
    # The prototype returned "Ece Ar"-like people for "library" (the letters "ar" are inside).
    result = resolver.resolve_person(word)
    assert result.kind == "none" and result.people == []


def test_unknown_person_has_suggestions_not_an_invented_match():
    result = resolver.resolve_person("Zeynep Yıldırım")
    assert result.kind == "none" and result.people == []
    assert resolver.resolve_person("Dr.").kind == "none"  # only a title


# --------------------------------------------------------- "nearest toilet" etc.
def test_nearest_toilet_follows_the_user_floor():
    assert codes(resolve("en yakın tuvalet", Origin(0, 50, 8))) == ["D-WC0"]
    assert codes(resolve("nearest toilet", Origin(1, 48, 8))) == ["D-WC1"]
    assert codes(resolve("nearest toilet", Origin(2, 50, 9))) == ["D-WC2"]


def test_without_a_position_the_first_by_code_is_offered_with_the_others():
    result = resolve("nearest toilet")
    assert result.kind == "exact" and codes(result) == ["D-WC0"]
    assert [s.code for s in result.suggestions] == ["D-WC1", "D-WC2"]


def test_accessible_filter_skips_places_without_step_free_access():
    result = resolve("nearest toilet", Origin(2, 50, 9), accessible=True)  # D-WC2 is not accessible
    assert codes(result) == ["D-WC1"]


def test_building_and_floor_filters_never_empty_the_pool():
    assert codes(resolve("D blokta 1. kattaki tuvalet")) == ["D-WC1"]
    assert codes(resolve("tuvalet 7. kat")) == ["D-WC0"]  # no toilet there: ignore the floor


def test_nearest_prayer_room_style_questions_use_the_named_candidates():
    parsed = ParsedQuery(
        intent=Intent.NAVIGATE,
        entities=Entities(facility_type="facility"),
        parsed_by="rules",
        text="en yakın kafeterya",
        room_candidates=("D-CAF", "G-CAF"),
    )
    assert codes(resolver.resolve(parsed, Origin(0, 15, 12))) == ["G-CAF"]


def test_a_general_kind_with_no_candidates_offers_nothing():
    parsed = ParsedQuery(
        intent=Intent.NAVIGATE,
        entities=Entities(facility_type="facility"),
        parsed_by="llm",
        text="somewhere",
    )
    assert resolver.resolve(parsed).kind == "none"


def test_gibberish_gets_no_suggestions_but_a_near_miss_does():
    nonsense = resolver.resolve_room("zzzzqqqq")
    assert nonsense.kind == "none" and nonsense.suggestions == []  # no noise as "suggestions"
    assert resolver.resolve("D999 nerede" and rules.parse_sync("D999 nerede")).suggestions


def test_a_query_that_merely_contains_a_surname_is_not_that_person():
    # The old bug: "ar" (Ece Ar) was found INSIDE other words. The check must be word by word.
    for word in ["arkadaş", "karar", "bilgisayar"]:
        assert resolver.resolve_person(word).people == [], word
    # A longer word that only looks similar may at most be offered as a question, never an answer.
    for word in ["demirtasoglu", "kayalar"]:
        assert resolver.resolve_person(word).kind != "exact", word


def test_a_piece_of_a_name_is_not_the_person():
    for piece in ["mir", "kay", "orn", "tas", "lin"]:  # inside Demirtaş, Kaya, Örnek, Aylin
        assert resolver.resolve_person(piece).people == [], piece
