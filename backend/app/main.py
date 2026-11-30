"""FastAPI application entry point."""

from __future__ import annotations

import logging
import shutil
import uuid
from datetime import date
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, File, Form, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles

from .config import settings
from .schemas import TTSRequest
from .security import SecurityMiddleware
from .extraction import (
    _ALLOWED_FOLLOWUP_FIELDS,
    build_extract_response,
    call_model_extract,
    call_model_extract_field,
    is_429_error,
    is_503_error,
)
from .commands import interpret_command
from .export import export_xlsx
from .samples import get_samples
from .tts import TTSNotConfiguredError, synthesize_speech
from .audio import (
    MAX_AUDIO_SECONDS,
    MAX_COMMAND_SECONDS,
    MAX_UPLOAD_BYTES,
    get_audio_duration_seconds,
    normalise_audio,
    validate_mime_type,
    verify_magic_bytes,
)

# Logging config: request id, route, status, latency only. Never log bodies or audio.
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s %(message)s",
)
logger = logging.getLogger(__name__)

# Determine static dir
STATIC_DIR = Path(__file__).resolve().parent.parent.parent / "static"

def _add_cors_if_configured(target_app: FastAPI) -> None:
    if settings.ALLOWED_ORIGINS:
        origins = [o.strip() for o in settings.ALLOWED_ORIGINS.split(",") if o.strip()]
        if origins:
            target_app.add_middleware(
                CORSMiddleware,
                allow_origins=origins,
                allow_credentials=False,
                allow_methods=["GET", "POST", "OPTIONS"],
                allow_headers=["Content-Type", "X-Access-Code"],
            )


def create_app() -> FastAPI:
    kwargs: dict = {
        "title": "Bol Register API",
        "version": "0.1.0",
    }
    if not settings.ENABLE_DOCS:
        kwargs.update(docs_url=None, redoc_url=None, openapi_url=None)
    new_app = FastAPI(**kwargs)
    new_app.add_middleware(SecurityMiddleware)
    _add_cors_if_configured(new_app)
    return new_app


app = create_app()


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
        "tts_configured": settings.tts_configured,
        "mode": "live" if settings.llm_configured else "sample",
        "access_code_required": bool(settings.APP_ACCESS_CODE),
    }


# --------------- Samples endpoint ---------------
@app.get("/api/samples")
async def samples():
    return get_samples()


async def _read_and_validate_audio(
    audio: UploadFile, request_id: str, max_seconds: int = MAX_AUDIO_SECONDS
) -> tuple[bytes, str] | JSONResponse:
    """Validate MIME, stream-cap size, verify magic bytes, check duration, and normalise."""
    content_type = audio.content_type or "application/octet-stream"
    if not validate_mime_type(content_type):
        return JSONResponse(
            status_code=415,
            content={"detail": "Unsupported media type. Only audio files are accepted.", "request_id": request_id},
        )

    # Streaming cap: read in 64 KB chunks up to MAX_UPLOAD_BYTES + 1
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = await audio.read(65536)
        if not chunk:
            break
        total += len(chunk)
        if total > MAX_UPLOAD_BYTES:
            return JSONResponse(
                status_code=413,
                content={"detail": "File too large. Maximum 2 MB.", "request_id": request_id},
            )
        chunks.append(chunk)
    audio_data = b"".join(chunks)

    if not verify_magic_bytes(audio_data, content_type):
        return JSONResponse(
            status_code=415,
            content={"detail": "File content does not match declared audio type.", "request_id": request_id},
        )

    ext_map = {
        "audio/ogg": ".ogg",
        "audio/mpeg": ".mp3",
        "audio/mp3": ".mp3",
        "audio/webm": ".webm",
        "audio/mp4": ".m4a",
        "audio/x-m4a": ".m4a",
    }
    ext = ext_map.get(content_type.lower().split(";")[0].strip(), ".wav")

    if shutil.which("ffprobe"):
        duration = get_audio_duration_seconds(audio_data, ext=ext)
        if duration > max_seconds:
            return JSONResponse(
                status_code=413,
                content={"detail": f"Audio too long. Maximum {max_seconds} seconds.", "request_id": request_id},
            )

    if shutil.which("ffmpeg"):
        try:
            audio_data = normalise_audio(audio_data, input_ext=ext)
            content_type = "audio/wav"
        except ValueError:
            return JSONResponse(
                status_code=415,
                content={"detail": "Could not decode audio file.", "request_id": request_id},
            )

    return audio_data, content_type


# --------------- Extract endpoint ---------------
@app.post("/api/extract")
async def extract(
    request: Request,
    audio: UploadFile = File(...),
    language: str = Form("hinglish"),
    today: str = Form(""),
    expected_field: str = Form(""),
    beneficiary_name: str = Form(""),
):
    request_id = str(uuid.uuid4())[:8]

    if language not in ("hinglish", "benglish"):
        language = "hinglish"

    today_date = date.today()
    if today:
        try:
            parsed = date.fromisoformat(today)
            if abs((parsed - today_date).days) <= 2:
                today_date = parsed
        except ValueError:
            pass
    today_str = today_date.isoformat()

    validated = await _read_and_validate_audio(audio, request_id)
    if isinstance(validated, JSONResponse):
        return validated
    audio_data, content_type = validated

    if not settings.llm_configured:
        return JSONResponse(
            status_code=503,
            content={"detail": "LLM not configured. Use sample mode.", "request_id": request_id},
        )

    try:
        if expected_field:
            ef = expected_field.strip()
            if ef not in _ALLOWED_FOLLOWUP_FIELDS:
                return JSONResponse(
                    status_code=422,
                    content={"detail": "Unsupported expected_field.", "request_id": request_id},
                )
            return await call_model_extract_field(
                audio_data, content_type, today_str, ef, beneficiary_name.strip()
            )
        extraction = await call_model_extract(audio_data, content_type, today_str, language)
        result = build_extract_response(extraction, language)
        return result.model_dump()
    except Exception as exc:
        logger.warning("Extraction failed [%s]", request_id)
        if is_503_error(exc):
            return JSONResponse(
                status_code=503,
                content={"detail": "Service busy. Please try again.", "request_id": request_id},
            )
        if is_429_error(exc):
            return JSONResponse(
                status_code=429,
                content={"detail": "Service busy. Rate limit reached.", "request_id": request_id},
            )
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

    validated = await _read_and_validate_audio(audio, request_id, max_seconds=MAX_COMMAND_SECONDS)
    if isinstance(validated, JSONResponse):
        return validated
    audio_data, content_type = validated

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


# --------------- TTS endpoint ---------------
@app.post("/api/tts")
async def tts(body: TTSRequest):
    request_id = str(uuid.uuid4())[:8]

    if not settings.tts_configured:
        return JSONResponse(
            status_code=503,
            content={"detail": "TTS not configured.", "request_id": request_id},
        )

    try:
        audio_bytes, media_type = await synthesize_speech(body.text, body.language)
        return Response(content=audio_bytes, media_type=media_type)
    except TTSNotConfiguredError:
        return JSONResponse(
            status_code=503,
            content={"detail": "TTS not configured.", "request_id": request_id},
        )
    except Exception:
        return JSONResponse(
            status_code=502,
            content={"detail": "TTS synthesis failed.", "request_id": request_id},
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
