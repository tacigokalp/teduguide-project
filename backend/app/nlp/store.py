"""Keeps one NlpService (Elif's language chain) in memory for the whole server.

The first question reads every place and person from the database to build the index;
the next questions reuse it. Same idea as app/routing/store.py for the walking map.
"""

from typing import Annotated

from fastapi import Depends

from app.db.repository import CampusRepository, get_repository
from app.nlp.index import CampusIndex
from app.nlp.service import NlpService

_service: NlpService | None = None


async def get_nlp(repo: Annotated[CampusRepository, Depends(get_repository)]) -> NlpService:
    global _service
    if _service is None:
        locations = await repo.all_location_records()
        people = await repo.all_person_records()
        service = NlpService(CampusIndex(locations, people))
        if not locations:
            return service  # the database is still empty: look again next time
        _service = service
    return _service


def forget_nlp() -> None:
    """Call this after places or people changed in the database (A-18 admin edits)."""
    global _service
    _service = None
