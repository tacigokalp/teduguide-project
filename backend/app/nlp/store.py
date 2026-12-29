"""Keeps one NlpService (Elif's language chain) in memory for the whole server.

The first question reads every place and person from the database to build the index;
the next questions reuse it. Same idea as app/routing/store.py for the walking map.
"""

from typing import Annotated

from fastapi import Depends

from app.core.config import get_settings
from app.db.repository import CampusRepository, get_repository
from app.nlp.index import CampusIndex
from app.nlp.llm import OllamaIntentParser
from app.nlp.service import NlpService

_service: NlpService | None = None
_changes = 0  # how many times the data changed since the server started


async def get_nlp(repo: Annotated[CampusRepository, Depends(get_repository)]) -> NlpService:
    global _service
    if _service is None:
        seen = _changes
        locations = await repo.all_location_records()
        people = await repo.all_person_records()
        index = CampusIndex(locations, people)
        settings = get_settings()
        llm = None
        if settings.ollama_url:  # optional: without it the rules do the work (C-07)
            llm = OllamaIntentParser(
                index, settings.ollama_url, settings.ollama_model, settings.ollama_timeout_s
            )
        service = NlpService(index, llm)
        if not locations:
            return service  # the database is still empty: look again next time
        if seen != _changes:
            return service  # an admin saved something while we were reading: do not keep it
        _service = service
    return _service


def forget_nlp() -> None:
    """Call this after places or people changed in the database (A-18 admin edits)."""
    global _service, _changes
    _service = None
    _changes += 1
