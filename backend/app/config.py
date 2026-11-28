"""Application configuration — reads environment once at import time."""

from __future__ import annotations

import os
from pydantic import SecretStr


class Settings:
    """Lightweight config holder. SecretStr for the API key."""

    GEMINI_API_KEY: SecretStr = SecretStr(os.getenv("GEMINI_API_KEY", ""))
    GEMINI_MODEL: str = os.getenv("GEMINI_MODEL", "gemini-2.0-flash")
    ALLOWED_ORIGINS: str = os.getenv("ALLOWED_ORIGINS", "")
    RATE_LIMIT_PER_MIN: int = int(os.getenv("RATE_LIMIT_PER_MIN", "12"))
    DAILY_REQUEST_CAP: int = int(os.getenv("DAILY_REQUEST_CAP", "300"))
    APP_ACCESS_CODE: str = os.getenv("APP_ACCESS_CODE", "")
    ENABLE_DOCS: bool = os.getenv("ENABLE_DOCS", "") == "1"

    @property
    def llm_configured(self) -> bool:
        key = self.GEMINI_API_KEY.get_secret_value()
        return bool(key and len(key) > 0)


settings = Settings()
