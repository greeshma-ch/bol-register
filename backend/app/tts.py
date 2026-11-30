"""Optional Gnani TTS integration with bounded in-memory cache (never writes to disk)."""

from __future__ import annotations

import base64
import json
import logging
import os
import uuid
from collections import OrderedDict

import httpx

from .config import settings

logger = logging.getLogger(__name__)

MAX_CACHE_ENTRIES = 64
_tts_cache: OrderedDict[tuple[str, str, str], tuple[bytes, str]] = OrderedDict()


class TTSNotConfiguredError(Exception):
    """Raised when Gnani TTS credentials are missing or empty."""


def clear_tts_cache() -> None:
    """Clear the in-memory TTS cache (for testing)."""
    _tts_cache.clear()


def _extract_audio_from_response(resp: httpx.Response) -> tuple[bytes, str]:
    """Handle raw audio/*, JSON base64, or SSE base64 chunks from Gnani TTS."""
    ct = resp.headers.get("content-type", "audio/mpeg").split(";")[0].strip().lower()

    if ct == "application/json":
        data = resp.json()
        b64 = data.get("audio") or data.get("audio_base64") or data.get("data") or ""
        return base64.b64decode(b64), "audio/mpeg"

    if ct == "text/event-stream":
        chunks: list[bytes] = []
        for line in resp.text.splitlines():
            line = line.strip()
            if not line.startswith("data:"):
                continue
            raw_part = line[5:].strip()
            if not raw_part or raw_part == "[DONE]":
                continue
            try:
                obj = json.loads(raw_part)
                b64 = (
                    obj.get("audio")
                    or obj.get("audio_base64")
                    or obj.get("chunk")
                    or obj.get("data")
                    or obj.get("audioContent")
                    or ""
                )
                if b64:
                    chunks.append(base64.b64decode(b64))
            except Exception:
                pass
        if chunks:
            return b"".join(chunks), "audio/mpeg"
        raise ValueError("Empty SSE audio stream")

    media_type = ct if ct.startswith("audio/") else "audio/mpeg"
    return resp.content, media_type


async def synthesize_speech(text: str, language: str) -> tuple[bytes, str]:
    """
    Synthesize speech via Gnani TTS API.
    - Uses GNANI_API_KEY from server config only.
    - Omits optional voice if GNANI_VOICE_* is unset/empty.
    - Never logs text or API key.
    - Never writes audio to disk.
    - Caches up to MAX_CACHE_ENTRIES in memory.
    """
    voice = (
        settings.GNANI_VOICE_BENGLISH
        if language == "benglish"
        else settings.GNANI_VOICE_HINGLISH
    ).strip()
    cache_key = (language, voice, text)
    if cache_key in _tts_cache:
        _tts_cache.move_to_end(cache_key)
        return _tts_cache[cache_key]

    request_id = str(uuid.uuid4())[:8]
    lang_code = "bn-IN" if language == "benglish" else "hi-IN"

    api_key = settings.GNANI_API_KEY.get_secret_value().strip().strip('"').strip("'")
    tts_url = settings.GNANI_TTS_URL.strip()
    if not api_key:
        logger.warning("Skipping Gnani TTS: GNANI_API_KEY is empty")
        raise TTSNotConfiguredError("GNANI_API_KEY is empty")
    if not tts_url:
        logger.warning("Skipping Gnani TTS url=%s lang=%s (missing URL)", tts_url, lang_code)
        raise TTSNotConfiguredError("GNANI_TTS_URL is empty")

    auth_header = (
        getattr(settings, "GNANI_TTS_AUTH_HEADER", "")
        or os.getenv("GNANI_TTS_AUTH_HEADER", "")
        or "X-API-Key-ID"
    ).strip()
    headers = {"Content-Type": "application/json"}
    if auth_header.lower() == "authorization":
        headers["Authorization"] = api_key if api_key.lower().startswith("bearer ") else f"Bearer {api_key}"
    else:
        headers[auth_header] = api_key

    payload: dict = {
        "text": text,
        "language": lang_code,
        "format": "mp3",
    }
    if settings.GNANI_TTS_MODEL:
        payload["model"] = settings.GNANI_TTS_MODEL
    if voice:
        payload["voice"] = voice

    logger.info("Calling Gnani TTS url=%s lang=%s", tts_url, lang_code)
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(
                tts_url,
                json=payload,
                headers=headers,
            )
            if resp.status_code in (400, 422):
                logger.warning(
                    "TTS synthesis %d [%s] body=%s; retrying with Vachana payload keys",
                    resp.status_code,
                    request_id,
                    resp.text[:300],
                )
                alt_payload: dict = {
                    "text": text,
                    "language": lang_code,
                    "lang": lang_code,
                    "format": "mp3",
                    "model": settings.GNANI_TTS_MODEL or "timbre-v2.5",
                    "voice": voice or "Nalini",
                    "speaker": voice or "Nalini",
                }
                resp = await client.post(tts_url, json=alt_payload, headers=headers)
            resp.raise_for_status()
            audio_bytes, media_type = _extract_audio_from_response(resp)
    except httpx.HTTPStatusError as exc:
        body_preview = exc.response.text[:300] if exc.response is not None else ""
        status_code = exc.response.status_code if exc.response is not None else "unknown"
        logger.warning("TTS synthesis HTTP error [%s] status=%s body=%s", request_id, status_code, body_preview)
        raise
    except Exception as exc:
        logger.warning("TTS synthesis connection error [%s]: %s", request_id, type(exc).__name__)
        raise

    _tts_cache[cache_key] = (audio_bytes, media_type)
    if len(_tts_cache) > MAX_CACHE_ENTRIES:
        _tts_cache.popitem(last=False)

    return audio_bytes, media_type
