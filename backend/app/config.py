"""Application configuration — reads environment (and optional root .env) once at import time."""

from __future__ import annotations

import os
import sys
from pathlib import Path
from pydantic import SecretStr


def _load_dotenv_if_present() -> None:
    """Populate os.environ from workspace-root .env using setdefault (never overwrites)."""
    if "PYTEST_CURRENT_TEST" in os.environ or "pytest" in sys.modules:
        return
    env_path = Path(__file__).resolve().parent.parent.parent / ".env"
    if not env_path.is_file():
        return
    try:
        for raw_line in env_path.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, _, val = line.partition("=")
            key = key.strip()
            val = val.strip().strip('"').strip("'")
            if key:
                os.environ.setdefault(key, val)
    except OSError:
        pass


_load_dotenv_if_present()


def _first_env(*names: str, default: str = "") -> str:
    """Return the first non-empty environment variable value among `names`."""
    for name in names:
        val = os.getenv(name, "").strip().strip('"').strip("'")
        if val:
            return val
    return default


class Settings:
    """Lightweight config holder. SecretStr for the API key."""

    GEMINI_API_KEY: SecretStr = SecretStr(os.getenv("GEMINI_API_KEY", ""))
    GEMINI_MODEL: str = os.getenv("GEMINI_MODEL", "gemini-2.0-flash")
    GEMINI_FALLBACK_MODEL: str = os.getenv("GEMINI_FALLBACK_MODEL", "")
    GEMINI_THINKING: str = os.getenv("GEMINI_THINKING", "")
    GNANI_API_KEY: SecretStr = SecretStr(_first_env("GNANI_API_KEY", "GNANI_TTS_API_KEY", "TTS_API_KEY"))
    GNANI_TTS_URL: str = _first_env("GNANI_TTS_URL", "TTS_URL", default="https://api.vachana.ai/api/v1/tts/sse")
    GNANI_TTS_MODEL: str = _first_env("GNANI_TTS_MODEL", "TTS_MODEL")
    GNANI_TTS_AUTH_HEADER: str = _first_env("GNANI_TTS_AUTH_HEADER", default="X-API-Key-ID")
    GNANI_VOICE_HINGLISH: str = os.getenv("GNANI_VOICE_HINGLISH", "")
    GNANI_VOICE_BENGLISH: str = os.getenv("GNANI_VOICE_BENGLISH", "")
    ALLOWED_ORIGINS: str = os.getenv("ALLOWED_ORIGINS", "")
    RATE_LIMIT_PER_MIN: int = int(os.getenv("RATE_LIMIT_PER_MIN", "12"))
    DAILY_REQUEST_CAP: int = int(os.getenv("DAILY_REQUEST_CAP", "300"))
    APP_ACCESS_CODE: str = os.getenv("APP_ACCESS_CODE", "")
    ENABLE_DOCS: bool = os.getenv("ENABLE_DOCS", "") == "1"

    @property
    def llm_configured(self) -> bool:
        key = self.GEMINI_API_KEY.get_secret_value()
        return bool(key and len(key) > 0)

    @property
    def tts_configured(self) -> bool:
        key = self.GNANI_API_KEY.get_secret_value()
        return bool(key and len(key) > 0)


settings = Settings()
