"""IT-SEC-003: send requests with a typed text and a position, then search the server log.

Starts the real server (uvicorn) on a free port, because only the real server writes the
access log. Works without a database: the requests may fail, but their log lines are written.
"""

import json
import logging
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

import pytest

from app.core.logs import HideQueryText

TYPED = "kutuphane543"  # what a user typed into the search box
X, Y = 543.21, 678.98  # a position (metres on the floor plan)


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
    port = free_port()
    server = subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "app.main:app", "--port", str(port)],
        cwd=Path(__file__).parents[1],
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )
    base = f"http://127.0.0.1:{port}/api/v1"
    try:
        for _ in range(100):  # wait until the server answers
            try:
                urllib.request.urlopen(f"{base}/health", timeout=1).read()
                break
            except OSError:
                time.sleep(0.1)
        send(f"{base}/locations/search?q={TYPED}")
        send(
            f"{base}/route",
            {
                "from": {"buildingCode": "D", "floor": 1, "x": X, "y": Y},
                "to": {"locationId": 1},
            },
        )
    finally:
        server.terminate()
        output, _ = server.communicate(timeout=10)
    return output


def test_the_requests_were_logged(server_log):
    """Otherwise the next tests would prove nothing."""
    assert "/locations/search" in server_log
    assert "/route" in server_log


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
