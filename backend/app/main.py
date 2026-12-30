"""The FastAPI app. Run it with: uvicorn app.main:app --reload"""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1 import (
    admin,
    admin_campus,
    admin_radio_map,
    downloads,
    health,
    locations,
    query,
    routes,
)
from app.core.config import get_settings
from app.core.errors import register_error_handlers
from app.core.logs import hide_query_text_in_access_log
from app.core.security import add_security_headers


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(title="TEDU Guide API", version=health.VERSION)

    # CORS: the browser only lets our frontend website call this server if we allow its address.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    register_error_handlers(app)
    hide_query_text_in_access_log()  # A-19: typed text never reaches the log
    add_security_headers(app)  # A-19
    app.include_router(health.router, prefix="/api/v1")
    app.include_router(locations.router, prefix="/api/v1")
    app.include_router(downloads.router, prefix="/api/v1")
    app.include_router(routes.router, prefix="/api/v1")
    app.include_router(query.router, prefix="/api/v1")
    app.include_router(admin.public, prefix="/api/v1")  # A-17: login and refresh
    app.include_router(admin.protected, prefix="/api/v1")  # A-17: needs a token
    app.include_router(admin_campus.router, prefix="/api/v1")  # A-18: needs a token
    app.include_router(admin_radio_map.router, prefix="/api/v1")  # A-20: role admin
    return app


app = create_app()
