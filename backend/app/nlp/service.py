"""The language chain as ONE call: text in, verified answer out.

    service = NlpService(index)
    outcome = service.answer(text, origin=..., accessible=...)

Order: fast path (an exact room code, no rules) -> rule parser -> local model (C-07, only if
OLLAMA_URL is set and the rules found nothing) -> resolver -> validation -> composer. S-11 builds the CampusIndex from the database and puts /query around this.
"""

from dataclasses import dataclass
from datetime import datetime

from app.core.text import fold_tr
from app.nlp.composer import QueryResponse, ResponseComposer
from app.nlp.cues import has_hours_cue, has_info_cue
from app.nlp.fastpath import FastPathParser
from app.nlp.hours import TURKEY
from app.nlp.index import CampusIndex
from app.nlp.llm import OllamaIntentParser
from app.nlp.parsed import Entities, Intent, ParsedQuery
from app.nlp.resolver import EntityResolver, Origin
from app.nlp.rules import RuleIntentParser
from app.nlp.validation import ValidationLayer, VerifiedResult


@dataclass(frozen=True)
class Outcome:
    parsed: ParsedQuery
    result: VerifiedResult
    response: QueryResponse


class NlpService:
    def __init__(self, index: CampusIndex, llm: OllamaIntentParser | None = None) -> None:
        self.index = index
        self._llm = llm
        self._fast = FastPathParser(index)
        self._rules = RuleIntentParser(index)
        self._resolver = EntityResolver(index)
        self._validation = ValidationLayer(index)
        self._composer = ResponseComposer()

    def answer(
        self,
        text: str,
        origin: Origin | None = None,
        accessible: bool = False,
        now: datetime | None = None,
    ) -> Outcome:
        text = self.index.keep_codes_whole(text)
        parsed = self._fast.parse_sync(text) or self._rules.parse_sync(text)
        if parsed.intent is Intent.UNKNOWN:
            parsed = self._rescue(parsed)
        if self._llm and parsed.parsed_by == "rules":
            parsed = self._ask_model(parsed, origin, accessible)
        result = self._validation.validate(
            parsed, self._resolver.resolve(parsed, origin, accessible)
        )
        response = self._composer.response(result, parsed.parsed_by, now or datetime.now(TURKEY))
        return Outcome(parsed, result, response)

    def _ask_model(
        self, rules: ParsedQuery, origin: Origin | None, accessible: bool
    ) -> ParsedQuery:
        """The model is asked only when the rules found nothing, and believed only when its
        suggestion leads to something in the database. Measured with qwen2.5:3b on the 200
        evaluation questions: asking it first lowered intent accuracy from 97% to 85%.
        """
        if rules.intent is Intent.GENERAL_INFO or self._found(rules, origin, accessible):
            return rules
        assert self._llm is not None
        model = self._llm.parse_sync(rules.text)
        return model if model and self._found(model, origin, accessible) else rules

    def _found(self, parsed: ParsedQuery, origin: Origin | None, accessible: bool) -> bool:
        return self._resolver.resolve(parsed, origin, accessible).kind != "none"

    def _rescue(self, parsed: ParsedQuery) -> ParsedQuery:
        """A bare or half-named place ("pool", "libary", "dekanlık saat kaçta kapanır").

        The rules did not recognise a place, but the words left over may still be one with a
        typing mistake. Only a SURE match counts here (the resolver says "exact"):
        "merhaba" or "thanks" must stay "not understood", not "could not find".
        """
        tokens = fold_tr(parsed.text).split()
        words = RuleIntentParser._leftover(tokens, parsed.text)
        if not words:
            return parsed
        found = self._resolver.resolve_room(words)
        if found.kind != "exact" or not found.locations:  # exact means sure enough
            return parsed
        code = found.locations[0].code
        if has_hours_cue(tokens):
            intent = Intent.QUERY_HOURS
        elif has_info_cue(tokens):
            intent = Intent.LOCATE
        else:
            intent = Intent.NAVIGATE
        return parsed.model_copy(
            update={
                "intent": intent,
                "entities": Entities(room=code),
                "room_candidates": (code,),
                "room_known": True,
                "confidence": 0.5,
            }
        )
