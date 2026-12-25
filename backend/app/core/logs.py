"""Keep what users type out of the server logs (A-19, Project.md A12).

Uvicorn writes one line per request, for example:
    127.0.0.1:55002 - "GET /api/v1/locations/search?q=D203 HTTP/1.1" 200
Everything after "?" is what the user typed, so it must not reach the log.
"""

import logging


class HideQueryText(logging.Filter):
    """Runs on every access log line just before it is written."""

    def filter(self, record: logging.LogRecord) -> bool:
        # record.args holds the five values of the line above:
        #   (client address, method, path with "?..." part, HTTP version, status)
        # Only touch a line of exactly that shape, so another log line is never broken.
        if isinstance(record.args, tuple) and len(record.args) == 5:
            values = list(record.args)
            values[2] = str(values[2]).split("?")[0]
            record.args = tuple(values)
        return True  # True = still write the line (only without the secret part)


def hide_query_text_in_access_log() -> None:
    logging.getLogger("uvicorn.access").addFilter(HideQueryText())
