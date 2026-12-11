"""NlpService and the parser changes behind C-11 (people, bare names, odd block letters)."""

import pytest

from app.nlp.evalset import EVAL_NOW, load_campus
from app.nlp.service import NlpService

service = NlpService(load_campus())


def ask(text: str):
    return service.answer(text, now=EVAL_NOW)


# ------------------------------------------------------------------ two people, one word
@pytest.mark.parametrize("text", ["kaya hoca nerede", "where is professor kaya", "Kaya"])
def test_two_people_with_one_surname_are_a_question_not_a_guess(text):
    out = ask(text)
    assert out.result.verified is False and out.result.outcome == "ambiguous"
    names = {p.full_name for p in out.result.person_options}
    assert names == {"Mert Kaya", "Selin Kaya"}


def test_the_full_name_settles_it():
    out = ask("Mert Kaya nerede")
    assert out.result.verified and out.result.person.full_name == "Mert Kaya"


# -------------------------------------------------- misspelled person with a title word
@pytest.mark.parametrize(
    "text, intent",
    [
        ("demirtash hocayı arıyorum", "find_person"),
        ("where is prof demirtash", "find_person"),
        ("demirtash hocanın ofis saatleri", "query_hours"),
    ],
)
def test_misspelled_surname_with_hoca_or_prof(text, intent):
    out = ask(text)
    assert out.parsed.intent.value == intent
    assert out.result.verified and out.result.person.full_name == "Aylin Demirtaş"


def test_an_unknown_person_with_a_title_is_not_found_not_invented():
    for text in ["Mehmet Yılmaz hoca nerede", "where is Dr. John Smith"]:
        out = ask(text)
        assert out.parsed.intent.value == "find_person"
        assert (out.result.verified, out.result.outcome) == (False, "none")
        assert out.result.person is None


# ---------------------------------------------------------- bare or half names (rescue)
@pytest.mark.parametrize(
    "text, code",
    [("pool", "E-POOL"), ("havuz", "E-POOL"), ("libary", "B-Library"), ("kütüphane?", "B-Library")],
)
def test_a_bare_place_word_is_answered_when_it_is_sure(text, code):
    out = ask(text)
    assert out.result.verified and [r.code for r in out.result.results] == [code]


@pytest.mark.parametrize(
    "text",
    [
        "merhaba",
        "thanks",
        "hello",
        "teşekkürler",
        "asdfghjkl",
        "tell me a joke",
        "final sınavları ne zaman",
    ],
)
def test_ordinary_words_are_still_not_understood(text):
    out = ask(text)
    assert out.parsed.intent.value == "unknown", text
    assert out.result.verified is False and out.response.results == []


def test_the_rescue_keeps_the_hours_or_info_meaning():
    assert ask("dean's office hours").parsed.intent.value == "query_hours"
    assert ask("what floor is the pool on").parsed.intent.value == "locate"


# ------------------------------------------------------------------ odd block letters
@pytest.mark.parametrize("text", ["Z404 nerede", "where is Z404", "z404"])
def test_a_code_with_an_unknown_block_letter_is_not_found_not_not_understood(text):
    out = ask(text)
    assert out.parsed.intent.value == "navigate"
    assert (out.result.verified, out.result.outcome) == (False, "none")
    assert out.response.answer.text == 'I could not find "Z404" on campus.' or "Z404" in (
        out.response.answer.text.upper()
    )


@pytest.mark.parametrize("text", ["I need a 100 students", "version b2 is out", "x1 kaç", "a 100"])
def test_short_or_loose_code_shapes_stay_out_of_it(text):
    assert ask(text).parsed.intent.value == "unknown"


# --------------------------------------------------------------- one candidate, not "which"
def test_a_single_candidate_is_offered_as_did_you_mean():
    out = ask("dekanlık nerede")  # one place looks like it, but not sure enough to say it is it
    assert out.result.outcome == "ambiguous" and len(out.result.options) == 1
    assert out.response.answer.text.startswith("Did you mean")
    assert out.response.answer.textTr.startswith("Bunu mu demek istediniz")
    assert ask("kafeterya nerede").response.answer.text.startswith("Which one do you mean")


@pytest.mark.parametrize(
    "text",
    ["Burak hoca ne zaman odasında", "when is Dr. Yıldız in his office", "Burak hoca ne zaman?"],
)
def test_when_or_ne_zaman_with_a_person_asks_for_office_hours(text):
    out = ask(text)
    assert out.parsed.intent.value == "query_hours"
    assert out.result.verified and out.result.person.full_name == "Burak Yıldız"


def test_when_alone_does_not_make_a_place_up():
    assert ask("when are the final exams").parsed.intent.value == "unknown"
    assert ask("ne zaman").parsed.intent.value == "unknown"


@pytest.mark.parametrize(
    "text", ["D232 hangi katta", "kütüphane hangi katta", "which floor is D232", "location of D203"]
)
def test_an_information_question_about_a_room_is_locate_not_navigate(text):
    # Regression: words like "hangi" must not turn "D232 hangi katta" into a bare room code.
    assert ask(text).parsed.intent.value == "locate"


def test_the_extra_words_do_not_leak_into_the_fast_path():
    from app.nlp.cues import is_filler, is_name_noise

    for word in ("hangi", "floor", "ofis", "until"):
        assert not is_filler(word) and is_name_noise(word)
