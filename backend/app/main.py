"""FastAPI application entry point."""

from __future__ import annotations

import logging
import uuid
from datetime import date, timedelta
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, File, Form, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles

from .config import settings
from .schemas import ExtractionRecord, ExtractionResponse, ExtractAPIResponse, MissingFieldInfo
from .security import SecurityMiddleware, rate_limiter
from .extraction import build_extract_response, call_model_extract
from .commands import interpret_command
from .export import export_xlsx
from .samples import get_samples
from .audio import (
    MAX_AUDIO_SECONDS,
    MAX_UPLOAD_BYTES,
    validate_mime_type,
    verify_magic_bytes,
)
from .validation import first_missing, get_followup_question

# Logging config: request id, route, status, latency only. Never log bodies or audio.
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s %(message)s",
)
logger = logging.getLogger(__name__)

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

# Add security middleware (rate limiting, access code)
app.add_middleware(SecurityMiddleware)

# CORS — only if ALLOWED_ORIGINS is set
if settings.ALLOWED_ORIGINS:
    origins = [o.strip() for o in settings.ALLOWED_ORIGINS.split(",") if o.strip()]
    if origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=origins,
            allow_credentials=False,
            allow_methods=["GET", "POST", "OPTIONS"],
            allow_headers=["Content-Type", "X-Access-Code"],
        )


# --------------- Security headers middleware ---------------
@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Permissions-Policy"] = "microphone=(self)"
    request_id = str(uuid.uuid4())
    response.headers["X-Request-Id"] = request_id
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


# --------------- Request logging middleware ---------------
@app.middleware("http")
async def log_requests(request: Request, call_next):
    import time
    start = time.time()
    response = await call_next(request)
    duration = time.time() - start
    # Only log route, status, latency — never bodies or headers
    logger.info(
        "%s %s %s %.3fs",
        request.method,
        request.url.path,
        response.status_code,
        duration,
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


# --------------- Samples endpoint ---------------
@app.get("/api/samples")
async def samples():
    return get_samples()


# --------------- Extract endpoint ---------------
@app.post("/api/extract")
async def extract(
    request: Request,
    audio: UploadFile = File(...),
    language: str = Form("hinglish"),
    today: str = Form(""),
):
    request_id = str(uuid.uuid4())[:8]

    # Validate language
    if language not in ("hinglish", "benglish"):
        language = "hinglish"

    # Validate today date
    today_date = date.today()
    if today:
        try:
            parsed = date.fromisoformat(today)
            # Must be within 2 days of server time
            if abs((parsed - today_date).days) <= 2:
                today_date = parsed
        except ValueError:
            pass
    today_str = today_date.isoformat()

    # Validate MIME type
    content_type = audio.content_type or "application/octet-stream"
    if not validate_mime_type(content_type):
        return JSONResponse(
            status_code=415,
            content={"detail": "Unsupported media type. Only audio files are accepted.", "request_id": request_id},
        )

    # Read and validate size
    audio_data = await audio.read()
    if len(audio_data) > MAX_UPLOAD_BYTES:
        return JSONResponse(
            status_code=413,
            content={"detail": "File too large. Maximum 2 MB.", "request_id": request_id},
        )

    # Verify magic bytes
    if not verify_magic_bytes(audio_data, content_type):
        return JSONResponse(
            status_code=415,
            content={"detail": "File content does not match declared audio type.", "request_id": request_id},
        )

    # Check if LLM is configured
    if not settings.llm_configured:
        return JSONResponse(
            status_code=503,
            content={"detail": "LLM not configured. Use sample mode.", "request_id": request_id},
        )

    # Call model
    try:
        extraction = await call_model_extract(audio_data, content_type, today_str, language)
        result = build_extract_response(extraction, language)
        return result.model_dump()
    except Exception:
        logger.warning("Extraction failed [%s]", request_id)
        return JSONResponse(
            status_code=502,
            content={"detail": "Extraction failed. Please try again.", "request_id": request_id},
        )


# --------------- Command endpoint ---------------
@app.post("/api/command")
async def command(
    request: Request,
    audio: UploadFile = File(...),
    language: str = Form("hinglish"),
    context: str = Form("consent"),
):
    request_id = str(uuid.uuid4())[:8]

    if language not in ("hinglish", "benglish"):
        language = "hinglish"
    if context not in ("consent", "confirm", "correct"):
        context = "consent"

    content_type = audio.content_type or "application/octet-stream"
    if not validate_mime_type(content_type):
        return JSONResponse(
            status_code=415,
            content={"detail": "Unsupported media type.", "request_id": request_id},
        )

    audio_data = await audio.read()
    if len(audio_data) > MAX_UPLOAD_BYTES:
        return JSONResponse(
            status_code=413,
            content={"detail": "File too large. Maximum 2 MB.", "request_id": request_id},
        )

    if not verify_magic_bytes(audio_data, content_type):
        return JSONResponse(
            status_code=415,
            content={"detail": "File content does not match declared audio type.", "request_id": request_id},
        )

    if not settings.llm_configured:
        return JSONResponse(
            status_code=503,
            content={"detail": "LLM not configured. Use on-screen buttons.", "request_id": request_id},
        )

    try:
        result = await interpret_command(audio_data, content_type, context)
        return result.model_dump()
    except Exception:
        logger.warning("Command interpretation failed [%s]", request_id)
        return JSONResponse(
            status_code=502,
            content={"detail": "Command interpretation failed.", "request_id": request_id},
        )


# --------------- Export endpoint ---------------
@app.post("/api/export")
async def export(request: Request):
    request_id = str(uuid.uuid4())[:8]
    try:
        body = await request.json()
        rows = body if isinstance(body, list) else body.get("rows", [])
        xlsx_bytes = export_xlsx(rows)
        return Response(
            content=xlsx_bytes,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": "attachment; filename=bol_register.xlsx"},
        )
    except Exception:
        logger.warning("Export failed [%s]", request_id)
        return JSONResponse(
            status_code=500,
            content={"detail": "Export failed.", "request_id": request_id},
        )


# --------------- Serve frontend (SPA) ---------------
if STATIC_DIR.is_dir():
    # Serve assets
    assets_dir = STATIC_DIR / "assets"
    if assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}")
    async def serve_spa(full_path: str):
        # Try to serve the exact file, otherwise index.html
        file_path = STATIC_DIR / full_path
        if full_path and file_path.is_file():
            return FileResponse(str(file_path))
        return FileResponse(str(STATIC_DIR / "index.html"))
