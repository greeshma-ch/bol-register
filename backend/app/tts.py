"""Optional Gnani TTS integration with bounded in-memory cache (never writes to disk)."""

from __future__ import annotations

import logging
import uuid
from collections import OrderedDict

import httpx

from .config import settings

logger = logging.getLogger(__name__)

MAX_CACHE_ENTRIES = 64
_tts_cache: OrderedDict[tuple[str, str], tuple[bytes, str]] = OrderedDict()


def clear_tts_cache() -> None:
    """Clear the in-memory TTS cache (for testing)."""
    _tts_cache.clear()


async def synthesize_speech(text: str, language: str) -> tuple[bytes, str]:
    """
    Synthesize speech via Gnani TTS API.
    - Uses GNANI_API_KEY from server config only.
    - Never logs text or API key.
    - Never writes audio to disk.
    - Caches up to MAX_CACHE_ENTRIES in memory.
    """
    cache_key = (language, text)
    if cache_key in _tts_cache:
        _tts_cache.move_to_end(cache_key)
        return _tts_cache[cache_key]

    request_id = str(uuid.uuid4())[:8]
    lang_code = "bn-IN" if language == "benglish" else "hi-IN"

    headers = {
        "Authorization": f"Bearer {settings.GNANI_API_KEY.get_secret_value()}",
        "Content-Type": "application/json",
    }
    payload = {
        "text": text,
        "language": lang_code,
        "format": "mp3",
    }

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(
                settings.GNANI_TTS_URL,
                json=payload,
                headers=headers,
            )
            resp.raise_for_status()
            audio_bytes = resp.content
            media_type = resp.headers.get("content-type", "audio/mpeg").split(";")[0].strip()
            if not media_type.startswith("audio/"):
                media_type = "audio/mpeg"
    except Exception:
        logger.warning("TTS synthesis failed [%s]", request_id)
        raise

    _tts_cache[cache_key] = (audio_bytes, media_type)
    if len(_tts_cache) > MAX_CACHE_ENTRIES:
        _tts_cache.popitem(last=False)

    return audio_bytes, media_type
