"""Security headers on every answer (A-19, Project.md A12).

They tell the browser to be careful with our answers. Nothing here changes what the API returns.
"""

from fastapi import FastAPI, Request, Response

HEADERS = {
    "X-Content-Type-Options": "nosniff",  # do not guess the type: JSON stays JSON
    "X-Frame-Options": "DENY",  # no other website may show us inside a frame
    "Referrer-Policy": "no-referrer",  # our addresses are not sent to other websites
    "Strict-Transport-Security": "max-age=31536000",  # use HTTPS only (ignored on http)
}
# Only for the API answers: the /docs page needs scripts from a CDN, so it does not get this one.
API_ONLY = {"Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'"}


def add_security_headers(app: FastAPI) -> None:
    @app.middleware("http")
    async def security_headers(request: Request, call_next) -> Response:  # type: ignore[no-untyped-def]
        response: Response = await call_next(request)
        response.headers.update(HEADERS)
        if request.url.path.startswith("/api/"):
            response.headers.update(API_ONLY)
        return response
