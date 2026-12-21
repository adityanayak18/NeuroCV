"""NeuroCV local API + static frontend host (single process)."""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response
from starlette.middleware.trustedhost import TrustedHostMiddleware

from neurocv import __version__
from neurocv.api.deps import AppState
from neurocv.api.routes import coach, history, sessions, system, voice
from neurocv.core.config import Settings, get_settings
from neurocv.core.errors import AppError
from neurocv.db import repository as repo
from neurocv.db.database import Database
from neurocv.services.cache import Cache
from neurocv.services.llm_router import Router
from neurocv.services.voice import VoiceEngine

log = logging.getLogger("neurocv")
API = "/api/v1"
# Static folders that hold optional downloaded models and runtimes (see frontend/scripts/setup-assets.mjs).
ASSET_DIRS = ("models/", "ort/", "mediapipe/", "characters/")


CSP = ("connect-src 'self' blob: data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; "
       "worker-src 'self' blob:")


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI):  # noqa: ANN202
        db = Database(settings.resolved_database_url)
        applied = await db.init()
        if applied:
            log.info("applied migrations %s", applied)
        async with db.sessionmaker() as s:
            await repo.ensure_default_profile(s)
        cache = Cache(db.sessionmaker, settings.cache_ttl_seconds, settings.cache_memory_entries, settings.cache_db_entries)
        app.state.neurocv = AppState(settings=settings, db=db, cache=cache, router=Router(settings, db.sessionmaker, cache),
                                     voice=VoiceEngine(settings.voice_dir))
        yield
        await db.dispose()

    app = FastAPI(title="NeuroCV API", version=__version__, lifespan=lifespan,
                  # No interactive docs page: FastAPI loads Swagger UI from a CDN, and the app must never need one.
                  openapi_url=f"{API}/openapi.json", docs_url=None, redoc_url=None)

    app.add_middleware(TrustedHostMiddleware, allowed_hosts=settings.allowed_hosts)
    app.add_middleware(CORSMiddleware, allow_origins=settings.allowed_origins, allow_credentials=False,
                       allow_methods=["GET", "POST", "PUT", "DELETE"], allow_headers=["Content-Type", "X-Profile-Id"])

    @app.middleware("http")
    async def guard(request: Request, call_next):  # noqa: ANN001, ANN202
        origin = request.headers.get("origin")
        if request.url.path.startswith(API) and request.method not in ("GET", "HEAD", "OPTIONS") and origin \
                and origin not in settings.allowed_origins:
            return JSONResponse(status_code=403, content=AppError(
                403, "ORIGIN_REJECTED", "Requests from this origin are not allowed.",
                "Open NeuroCV from its own address (http://127.0.0.1:8000).").body())
        response: Response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Permissions-Policy", "camera=(self), microphone=(self), geolocation=()")
        # The browser may only talk to this local server. This also stops third-party library telemetry
        # (e.g. MediaPipe's built-in usage logger) in the page and in workers.
        response.headers.setdefault("Content-Security-Policy", CSP)
        # Cross-origin isolation: everything is same-origin anyway, and it lets the on-device speech model
        # use multi-threaded WebAssembly (SharedArrayBuffer).
        response.headers.setdefault("Cross-Origin-Opener-Policy", "same-origin")
        response.headers.setdefault("Cross-Origin-Embedder-Policy", "require-corp")
        if request.url.path.startswith(API):
            response.headers.setdefault("Cache-Control", "no-store")
        return response

    @app.exception_handler(AppError)
    async def app_error(_: Request, exc: AppError) -> JSONResponse:
        return JSONResponse(status_code=exc.status, content=exc.body())

    @app.exception_handler(RequestValidationError)
    async def validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
        details = [{"field": ".".join(str(x) for x in e.get("loc", [])[1:]), "message": e.get("msg", "")}
                   for e in exc.errors()[:10]]
        return JSONResponse(status_code=422, content=AppError(
            422, "VALIDATION_ERROR", "Some fields are invalid.", "Correct the highlighted fields and try again.",
            details).body())

    for r in (system.router, sessions.router, history.router, coach.router, voice.router):
        app.include_router(r, prefix=API)

    dist: Path = settings.frontend_dist
    if dist.is_dir() and (dist / "index.html").exists():
        index = dist / "index.html"

        @app.get("/{path:path}", include_in_schema=False)
        async def spa(path: str) -> Response:
            if path.startswith("api/"):
                return JSONResponse(status_code=404, content=AppError(404, "NOT_FOUND", "Unknown API route.", "Check the URL.").body())
            target = (dist / path).resolve()
            if path and target.is_file() and dist.resolve() in target.parents:
                headers = {"Cache-Control": "public, max-age=31536000, immutable"} if path.startswith("assets/") \
                    else {"Cache-Control": "no-cache"}
                return FileResponse(target, headers=headers)
            if path.startswith(ASSET_DIRS):
                # A missing model or runtime file must be a real 404, not the app page, so the UI can say so.
                return Response(status_code=404, content="Not installed. Run scripts\\setup.ps1.", media_type="text/plain")
            return FileResponse(index, headers={"Cache-Control": "no-cache"})

    return app


app = create_app()  # uvicorn neurocv.main:app
