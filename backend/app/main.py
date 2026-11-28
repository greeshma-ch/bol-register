"""FastAPI application entry point."""

from __future__ import annotations

import uuid
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from .config import settings

# Determine static dir
STATIC_DIR = Path(__file__).resolve().parent.parent.parent / "static"

# Create app — disable docs unless ENABLE_DOCS=1
app_kwargs: dict = {
    "title": "Bol Register API",
    "version": "0.1.0",
}
if not settings.ENABLE_DOCS:
    app_kwargs.update(docs_url=None, redoc_url=None, openapi_url=None)

app = FastAPI(**app_kwargs)


# --------------- Security headers middleware ---------------
@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Permissions-Policy"] = "microphone=(self)"
    response.headers["X-Request-Id"] = str(uuid.uuid4())
    # CSP — allow 'unsafe-inline' for styles only (Tailwind/Vite)
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; "
        "connect-src 'self'; "
        "media-src 'self' blob:; "
        "img-src 'self' data:; "
        "style-src 'self' 'unsafe-inline'; "
        "frame-ancestors 'none'"
    )
    return response


# --------------- Health endpoint ---------------
@app.get("/api/health")
async def health():
    return {
        "status": "ok",
        "llm_configured": settings.llm_configured,
        "mode": "live" if settings.llm_configured else "sample",
    }


# --------------- Serve frontend (SPA) ---------------
if STATIC_DIR.is_dir():
    app.mount("/assets", StaticFiles(directory=str(STATIC_DIR / "assets")), name="assets")

    @app.get("/{full_path:path}")
    async def serve_spa(full_path: str):
        # Try to serve the exact file, otherwise index.html
        file_path = STATIC_DIR / full_path
        if full_path and file_path.is_file():
            return FileResponse(str(file_path))
        return FileResponse(str(STATIC_DIR / "index.html"))
