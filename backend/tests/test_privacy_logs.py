"""IT-SEC-003: send requests with a typed text and a position, then search the server log.

Starts the real server (uvicorn) on a free port inside this test, because only the real server
writes the access log. The database is replaced by a fake one, so the test never waits for a
database (on some computers a missing database made each request hang until a timeout).
"""

import json
import logging
import socket
import threading
import time
import urllib.error
import urllib.request

import pytest
import uvicorn

from app.core.logs import HideQueryText
from app.db.repository import get_repository
from app.main import app
from app.nlp import store as nlp_store
from app.routing import store as graph_store

TYPED = "kutuphane543"  # what a user typed into the search box
X, Y = 543.21, 678.98  # a position (metres on the floor plan)


class FakeRepository:
    """Answers at once: an empty campus."""

    async def search(self, folded, type, building, limit, key=""):
        return []

    async def all_nodes(self):
        return []

    async def all_edges(self):
        return []

    async def all_location_records(self):
        return []

    async def all_person_records(self):
        return []

    async def get_door(self, location_id):
        return None


class Collect(logging.Handler):
    """Keeps every log line the server writes."""

    def __init__(self) -> None:
        super().__init__()
        self.lines: list[str] = []

    def emit(self, record: logging.LogRecord) -> None:
        self.lines.append(record.getMessage())


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def send(url: str, body: dict | None = None) -> None:
    data = json.dumps(body).encode() if body is not None else None
    request = urllib.request.Request(url, data, {"Content-Type": "application/json"})
    try:
        urllib.request.urlopen(request, timeout=10).read()
    except urllib.error.HTTPError:
        pass  # an error answer is fine: only the log matters here


@pytest.fixture(scope="module")
def server_log() -> str:
    collect = Collect()
    loggers = [logging.getLogger(name) for name in ("uvicorn.access", "uvicorn.error")]
    for logger in loggers:
        logger.addHandler(collect)
        logger.setLevel(logging.INFO)
    app.dependency_overrides[get_repository] = FakeRepository
    port = free_port()
    # log_config=None: uvicorn keeps our logging setup, so the lines reach `collect`.
    server = uvicorn.Server(uvicorn.Config(app, port=port, log_config=None, lifespan="off"))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    base = f"http://127.0.0.1:{port}/api/v1"
    try:
        for _ in range(100):  # wait until the server is up
            if server.started:
                break
            time.sleep(0.05)
        send(f"{base}/locations/search?q={TYPED}")
        send(
            f"{base}/route",
            {
                "from": {"buildingCode": "D", "floor": 1, "x": X, "y": Y},
                "to": {"locationId": 1},
            },
        )
        send(
            f"{base}/query",
            {"text": TYPED, "origin": {"buildingCode": "D", "floor": 1, "x": X, "y": Y}},
        )
    finally:
        server.should_exit = True
        thread.join(timeout=10)
        app.dependency_overrides.clear()
        graph_store.forget_graph()
        nlp_store.forget_nlp()
        for logger in loggers:
            logger.removeHandler(collect)
    return "\n".join(collect.lines)


def test_the_requests_were_logged(server_log):
    """Otherwise the next tests would prove nothing."""
    assert "/locations/search" in server_log
    assert "/route" in server_log
    assert "/query" in server_log


def test_typed_text_is_not_in_the_log(server_log):
    assert TYPED not in server_log


def test_position_is_not_in_the_log(server_log):
    assert str(X) not in server_log and str(Y) not in server_log


def test_the_filter_keeps_the_rest_of_the_line():
    record = logging.LogRecord(
        "uvicorn.access",
        logging.INFO,
        __file__,
        1,
        '%s - "%s %s HTTP/%s" %d',
        ("127.0.0.1:5000", "GET", "/api/v1/locations/search?q=D203", "1.1", 200),
        None,
    )
    assert HideQueryText().filter(record) is True
    line = record.getMessage()
    assert "D203" not in line
    assert '"GET /api/v1/locations/search' in line and line.endswith(" 200")
