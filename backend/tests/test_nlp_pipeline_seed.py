"""End to end: question text -> parser -> resolver -> validation -> composer, on the REAL seed.

Unlike the other NLP tests this builds the index from data/seed/fake_d_block.json with
every field a database row has (id, floor, coordinates, hours, people with offices), the
way the /query service (S-11) will fill it. Whatever is added to the seed later is covered
automatically: every place and every person must be found by code, by name and by typing
mistakes, and nothing may come back that is not in the seed.
"""

import json
from datetime import datetime
from pathlib import Path

import pytest

from app.nlp.composer import ResponseComposer
from app.nlp.fastpath import FastPathParser
from app.nlp.hours import TURKEY
from app.nlp.index import CampusIndex, LocationRecord, PersonRecord
from app.nlp.resolver import EntityResolver, Origin
from app.nlp.rules import RuleIntentParser
from app.nlp.validation import ValidationLayer

SEED = json.loads(
    (Path(__file__).resolve().parents[2] / "data" / "seed" / "fake_d_block.json").read_text(
        encoding="utf-8"
    )
)
BLOCK = SEED["building"]["code"] if isinstance(SEED["building"], dict) else "D"
NOW = datetime(2026, 12, 14, 10, 30, tzinfo=TURKEY)  # a Monday


def _build() -> CampusIndex:
    locations = [
        LocationRecord(
            code=loc["code"],
            name=loc["name"],
            name_tr=loc.get("name_tr"),
            type=loc["type"],
            id=i,
            building=BLOCK,
            floor=loc["level"],
            x=loc["x"],
            y=loc["y"],
            accessible=loc.get("accessible", True),
            opening_hours=loc.get("opening_hours"),
        )
        for i, loc in enumerate(SEED["locations"], start=1)
    ]
    people = [
        PersonRecord(
            full_name=p["full_name"],
            location_code=p.get("office"),
            id=i,
            title=p.get("title"),
            role=p.get("role"),
            office_hours=p.get("office_hours"),
        )
        for i, p in enumerate(SEED["people"], start=1)
    ]
    return CampusIndex(locations, people)


index = _build()
fast, rules = FastPathParser(index), RuleIntentParser(index)
resolver, validation, composer = EntityResolver(index), ValidationLayer(index), ResponseComposer()
IDS = {loc.id: loc for loc in index.locations}


def run(text: str, origin: Origin | None = None, accessible: bool = False):
    parsed = fast.parse_sync(text) or rules.parse_sync(text)
    result = validation.validate(parsed, resolver.resolve(parsed, origin, accessible))
    return parsed, result, composer.response(result, parsed.parsed_by, NOW)


def assert_real(result) -> None:
    for item in [*result.results, *result.options]:
        row = IDS[item.locationId]  # KeyError = an id that is not in the seed
        assert (item.code, item.name, item.floor) == (row.code, row.name, row.floor)


@pytest.mark.parametrize("loc", index.locations, ids=lambda loc: loc.code)
def test_every_place_is_found_by_its_code(loc):
    for text in (
        loc.code,
        f"where is {loc.code}",
        f"{loc.code} nerede",
        f"how do I get to {loc.code}",
    ):
        _, result, body = run(text)
        assert_real(result)
        shown = {r.code for r in result.results} | {o.code for o in result.options}
        assert loc.code in shown, (text, result.outcome, shown)
        assert body.answer.text and body.answer.textTr


@pytest.mark.parametrize("loc", index.locations, ids=lambda loc: loc.code)
def test_every_place_is_found_by_its_name(loc):
    """A name that two places share is a question; any other name is one exact answer."""
    for name in filter(None, (loc.name, loc.name_tr)):
        sharing = [o for o in index.locations if name in (o.name, o.name_tr)]
        result = resolver.resolve_room(name)
        assert loc.code in {x.code for x in result.locations}, (name, result.kind)
        assert result.kind == ("exact" if len(sharing) == 1 else "ambiguous"), (name, result.kind)


def test_nothing_in_a_code_with_a_slipped_digit_goes_unanswered():
    for loc in index.locations:
        if loc.code[0] == "D" and loc.code[1:].isdigit():
            slipped = loc.code[:-1] + ("9" if loc.code[-1] != "9" else "8")
            if index.location_by_code(slipped):
                continue
            result = resolver.resolve_room(slipped)
            assert result.kind in ("exact", "ambiguous") or result.suggestions, slipped
            assert loc.code in {x.code for x in [*result.locations, *result.suggestions]}, slipped


@pytest.mark.parametrize("person", index.people, ids=lambda p: p.full_name)
def test_every_person_is_found_with_their_office(person):
    surname = person.full_name.split()[-1]
    for text in (
        person.full_name,
        surname,
        f"{surname} hoca nerede",
        f"where is {person.full_name}",
    ):
        _, result, body = run(text)
        assert_real(result)
        assert result.person is None or result.person.id in {p.id for p in index.people}
        names = {p.full_name for p in index.people if p.full_name.split()[-1] == surname}
        if len(names) == 1:
            assert result.person is not None and result.person.full_name == person.full_name, text
            assert result.verified is True
            office = [r.code for r in result.results]
            assert office == ([person.location_code] if person.location_code else []), text
        assert body.answer.text and body.answer.textTr


def test_the_office_hours_in_the_seed_are_understood():
    people_with_hours = [p for p in index.people if p.office_hours]
    assert people_with_hours, "the seed has no people with office hours any more"
    for person in people_with_hours:
        surname = person.full_name.split()[-1]
        _, result, body = run(f"office hours of {surname}")
        assert result.verified and "office hours" in body.answer.text, (surname, body.answer.text)
        assert "None" not in body.answer.text + body.answer.textTr


def test_D999_is_not_found_on_the_real_seed():
    _, result, body = run("where is D999")
    assert (result.verified, result.outcome, result.results) == (False, "none", [])
    assert body.answer.text == 'I could not find "D999" on campus.'
    assert 0 < len(result.options) <= 3
    assert body.model_dump(mode="json")["verified"] is False
    assert_real(result)


def test_nearest_toilet_on_every_floor_is_on_or_next_to_that_floor():
    toilets = [loc for loc in index.locations if loc.type == "wc"]
    if not toilets:
        pytest.skip("no toilets in the seed")
    for floor in {loc.floor for loc in index.locations}:
        _, result, _ = run("en yakın tuvalet", Origin(floor, 0.0, 0.0))
        best = result.results[0]
        gap = abs(best.floor - floor)
        assert gap == min(abs(t.floor - floor) for t in toilets), (floor, best.code)


def test_an_inaccessible_place_is_never_offered_when_step_free_is_needed():
    for floor in {loc.floor for loc in index.locations}:
        _, result, _ = run("nearest toilet", Origin(floor, 0.0, 0.0), accessible=True)
        accessible_exists = any(loc.accessible for loc in index.locations if loc.type == "wc")
        if accessible_exists and result.results:
            assert IDS[result.results[0].locationId].accessible


@pytest.mark.parametrize(
    "text",
    ["", " ", "merhaba", "hava nasıl", "????", "a", "DROP TABLE locations;", "💥" * 40, "x" * 3000],
)
def test_odd_input_never_crashes_and_never_claims_anything(text):
    _, result, body = run(text)
    assert_real(result)
    assert result.verified is False or result.results or result.person
    assert body.answer.text.strip() and body.answer.textTr.strip()
