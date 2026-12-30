"""A-19: every answer carries the security headers. No database needed."""

import pytest
from fastapi.testclient import TestClient

from app.api.v1 import health
from app.core.security import API_ONLY, HEADERS
from app.main import app

client = TestClient(app)


@pytest.fixture(autouse=True)
def no_database(monkeypatch):
    async def unknown():
        return "unknown"

    monkeypatch.setattr(health, "radio_map_state", unknown)


def test_api_answers_have_all_headers():
    r = client.get("/api/v1/health")
    for name, value in {**HEADERS, **API_ONLY}.items():
        assert r.headers[name] == value


def test_error_answers_have_them_too():
    r = client.get("/api/v1/no-such-page")
    assert r.status_code == 404
    assert r.headers["X-Content-Type-Options"] == "nosniff"


def test_the_docs_page_still_works():
    r = client.get("/docs")
    assert r.status_code == 200
    assert "Content-Security-Policy" not in r.headers
    assert r.headers["X-Frame-Options"] == "DENY"
