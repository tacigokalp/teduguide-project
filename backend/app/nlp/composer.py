"""ResponseComposer (step C-09, test UT-NLP-006).

The text the user reads comes from fixed Turkish and English templates plus values of
database records. The AI may extract what the user means; it never writes what the user
reads. Both languages are always produced because the API answers with `text` and `textTr`
(docs/api-contract.md 2.3) and the app picks one.

Turkish grammar: many sentences would need a suffix after a name or a number ("22:00'ye
kadar", "Çapın'ın"). The right suffix depends on how the word sounds, so the templates are
worded to need none ("22:00 saatine kadar", "ofisi: ...").
"""

from datetime import datetime

from pydantic import BaseModel

from app.nlp.hours import TURKEY, format_intervals, format_time, intervals_on, status_at
from app.nlp.index import LocationRecord, PersonRecord
from app.nlp.normalizer import code_key
from app.nlp.parsed import Intent
from app.nlp.validation import ResultItem, VerifiedResult

# Type of place -> Turkish noun with its ending ("sınıf" + "tır"): fixed forms, no guessing.
_NOUN_TR = {
    "classroom": "sınıftır",
    "lab": "laboratuvardır",
    "amphi": "amfidir",
    "studio": "stüdyodur",
    "meeting": "toplantı odasıdır",
    "office": "ofistir",
    "wc": "tuvalettir",
}


_NOT_STEP_FREE_EN = "I found no step-free option, so this place may not be accessible."
_NOT_STEP_FREE_TR = (
    "Engelli erişimine uygun bir seçenek bulamadım, bu yer erişilebilir olmayabilir."
)


class Answer(BaseModel):
    text: str
    textTr: str


class Clarification(BaseModel):
    question: str
    questionTr: str
    options: list[ResultItem]


class QueryResponse(BaseModel):
    """The body of POST /api/v1/query (docs/api-contract.md 2.3), field for field."""

    intent: Intent
    parsedBy: str
    verified: bool
    answer: Answer
    results: list[ResultItem]
    clarification: Clarification | None
    route: dict | None = None  # filled by the route service (S-11), never by the AI


# ------------------------------------------------------------------- small helpers
def _floor_en(floor: int) -> str:
    if floor == 0:
        return "ground floor"
    return (
        "basement" if floor == -1 else f"basement {abs(floor)}" if floor < 0 else f"floor {floor}"
    )


def _floor_tr(floor: int) -> str:
    if floor == 0:
        return "zemin kat"
    if floor == -1:
        return "bodrum kat"
    return f"{abs(floor)}. bodrum kat" if floor < 0 else f"{floor}. kat"


def _floor_tr_at(floor: int) -> str:
    """ "2. kattaki", "zemin kattaki": the form that sits before a noun."""
    return _floor_tr(floor) + "taki" if floor <= 0 else f"{floor}. kattaki"


def _name_has_code(loc: LocationRecord) -> bool:
    return code_key(loc.code) in code_key(loc.name)


def _person_label(person: PersonRecord) -> str:
    return " ".join(part for part in (person.title, person.full_name) if part)


def _label_en(loc: LocationRecord) -> str:
    return loc.name if _name_has_code(loc) else f"{loc.name} ({loc.code})"


def _label_tr(loc: LocationRecord) -> str:
    name = loc.name_tr or loc.name
    return name if code_key(loc.code) in code_key(name) else f"{name} ({loc.code})"


def _block_en(loc: LocationRecord) -> str:
    return f"Block {loc.building}, " if loc.building else ""


def _block_tr(loc: LocationRecord) -> str:
    return f"{loc.building} Blok" if loc.building else ""


def _where_en(loc: LocationRecord) -> str:
    floor = _floor_en(loc.floor) if loc.floor is not None else "unknown floor"
    if _name_has_code(loc):
        return f"{loc.code} is {loc.name}, {_block_en(loc)}{floor}."
    return f"{loc.name} is in {_block_en(loc)}{floor} (code {loc.code})."


def _where_tr(loc: LocationRecord) -> str:
    block = _block_tr(loc)
    name = loc.name_tr or loc.name
    if loc.floor is None:
        return f"{name} ({loc.code}), {block}.".replace(" ,", ",")
    noun = _NOUN_TR.get(loc.type)
    if noun and _name_has_code(loc):
        return f"{loc.code}, {block} {_floor_tr_at(loc.floor)} {noun}."
    return f"{name}: {block}, {_floor_tr(loc.floor)} (kod {loc.code})."


# --------------------------------------------------------------------- the composer
class ResponseComposer:
    def compose(self, result: VerifiedResult, now: datetime) -> Answer:
        """The answer in both languages. `now` is the moment hours are judged at."""
        if result.outcome == "unknown":
            return Answer(
                text='I did not understand that. Try something like "Where is D232?".',
                textTr='Bunu anlayamadım. Şöyle sormayı deneyin: "D232 nerede?".',
            )
        if result.outcome == "none":
            return self._not_found(result)
        if result.outcome == "ambiguous":
            question = self.clarification(result)
            assert question is not None
            return Answer(text=question.question, textTr=question.questionTr)
        answer = self._answer(result, now)
        if result.accessible_unmet:
            return Answer(
                text=f"{answer.text} {_NOT_STEP_FREE_EN}",
                textTr=f"{answer.textTr} {_NOT_STEP_FREE_TR}",
            )
        return answer

    def _answer(self, result: VerifiedResult, now: datetime) -> Answer:
        if result.intent is Intent.QUERY_HOURS:
            return self._hours(result, now)
        if result.intent is Intent.FIND_PERSON and result.person is not None:
            return self._person(result)
        if result.person is not None:  # asked "where is <name>": it was a person
            return self._person(result)
        place = result.places[0]
        return Answer(text=_where_en(place), textTr=_where_tr(place))

    def response(self, result: VerifiedResult, parsed_by: str, now: datetime) -> QueryResponse:
        """Everything the /query endpoint returns (without the route)."""
        question = self.clarification(result)
        return QueryResponse(
            intent=result.intent,
            parsedBy=parsed_by,
            verified=result.verified,
            answer=self.compose(result, now),
            results=result.results,
            clarification=question,
        )

    def clarification(self, result: VerifiedResult) -> Clarification | None:
        """The question with up to 3 options, or None when there is nothing to choose from."""
        if result.outcome == "ambiguous":
            one = len(result.person_options or result.option_places) == 1  # only one candidate
            en, tr = (
                ("Did you mean", "Bunu mu demek istediniz")
                if one
                else ("Which one do you mean", "Hangisini kastettiniz")
            )
        elif result.outcome == "none":
            en, tr = "Did you mean", "Bunu mu demek istediniz"
        else:
            return None
        if result.person_options:
            labels_en = labels_tr = [_person_label(p) for p in result.person_options]
        else:
            labels_en = [_label_en(p) for p in result.option_places]
            labels_tr = [_label_tr(p) for p in result.option_places]
        if not labels_en:
            return None
        return Clarification(
            question=f"{en}: {', '.join(labels_en)}?",
            questionTr=f"{tr}: {', '.join(labels_tr)}?",
            options=result.options,
        )

    # -------------------------------------------------------------------- pieces
    @staticmethod
    def _not_found(result: VerifiedResult) -> Answer:
        if result.asked:
            return Answer(
                text=f'I could not find "{result.asked}" on campus.',
                textTr=f'"{result.asked}" kampüste bulunamadı.',
            )
        return Answer(text="I could not find that on campus.", textTr="Bunu kampüste bulamadım.")

    @staticmethod
    def _person(result: VerifiedResult) -> Answer:
        person = result.person
        assert person is not None
        label = _person_label(person)
        if not result.places:
            return Answer(
                text=f"{label} is in our directory, but I have no office for them.",
                textTr=f"{label} rehberde var, ama ofis bilgisi yok.",
            )
        office = result.places[0]
        floor_en = _floor_en(office.floor) if office.floor is not None else "unknown floor"
        floor_tr = _floor_tr(office.floor) if office.floor is not None else "kat bilinmiyor"
        return Answer(
            text=f"{label}'s office is {office.code}, {_block_en(office)}{floor_en}.",
            textTr=f"{label} ofisi: {office.code}, {_block_tr(office)}, {floor_tr}.",
        )

    @staticmethod
    def _hours(result: VerifiedResult, now: datetime) -> Answer:
        if result.person is not None:
            return ResponseComposer._office_hours(result.person, now)
        place = result.places[0]
        name_en, name_tr = place.name, place.name_tr or place.name
        status = status_at(place.opening_hours, now)
        if status is None:
            return Answer(
                text=f"I do not have opening hours for {name_en}.",
                textTr=f"{name_tr} için açılış saati bilgisi yok.",
            )
        if status.is_open and status.closes_at is not None:
            until = format_time(status.closes_at)
            return Answer(
                text=f"{name_en} is open today until {until}.",
                textTr=f"{name_tr} bugün {until} saatine kadar açık.",
            )
        if status.opens_at is not None:
            at = format_time(status.opens_at)
            return Answer(
                text=f"{name_en} is closed now. It opens at {at}.",
                textTr=f"{name_tr} şu an kapalı. Açılış saati {at}.",
            )
        if status.intervals_today:
            return Answer(
                text=f"{name_en} is closed for the rest of today.",
                textTr=f"{name_tr} bugünlük kapandı.",
            )
        return Answer(text=f"{name_en} is closed today.", textTr=f"{name_tr} bugün kapalı.")

    @staticmethod
    def _office_hours(person: PersonRecord, now: datetime) -> Answer:
        label = _person_label(person)
        today = intervals_on(person.office_hours, now.astimezone(TURKEY).date())
        if today is None:
            return Answer(
                text=f"I do not have office hours for {label}.",
                textTr=f"{label} için ofis saati bilgisi yok.",
            )
        if not today:
            return Answer(
                text=f"{label} has no office hours today.",
                textTr=f"{label} için bugün ofis saati yok.",
            )
        spans = format_intervals(tuple(today))
        return Answer(
            text=f"{label}'s office hours today: {spans}.",
            textTr=f"{label} için bugünkü ofis saatleri: {spans}.",
        )
