"""Security middleware: rate limiting, access code, header checks."""

from __future__ import annotations

import hmac
import time
import logging
from collections import defaultdict
from typing import Callable

from fastapi import Request, Response
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import JSONResponse

from .config import settings

logger = logging.getLogger(__name__)


# ==================== In-memory rate limiter ====================

class RateLimiter:
    """Simple in-memory per-IP rate limiter with daily cap."""

    def __init__(self, per_min: int = 12, daily_cap: int = 300):
        self.per_min = per_min
        self.daily_cap = daily_cap
        self._minute_counts: dict[str, list[float]] = defaultdict(list)
        self._daily_counts: dict[str, int] = defaultdict(int)
        self._daily_reset: float = 0.0

    def _cleanup_minute(self, ip: str, now: float) -> None:
        cutoff = now - 60.0
        self._minute_counts[ip] = [t for t in self._minute_counts[ip] if t > cutoff]

    def _maybe_reset_daily(self, now: float) -> None:
        if now - self._daily_reset > 86400:
            self._daily_counts.clear()
            self._daily_reset = now

    def check(self, ip: str) -> bool:
        """Return True if request is allowed, False if rate limited."""
        now = time.time()
        self._maybe_reset_daily(now)
        self._cleanup_minute(ip, now)

        # Check daily cap
        if self._daily_counts[ip] >= self.daily_cap:
            return False

        # Check per-minute
        if len(self._minute_counts[ip]) >= self.per_min:
            return False

        self._minute_counts[ip].append(now)
        self._daily_counts[ip] += 1
        return True

    @property
    def total_daily_requests(self) -> int:
        return sum(self._daily_counts.values())


# Global rate limiter instance
rate_limiter = RateLimiter(
    per_min=settings.RATE_LIMIT_PER_MIN,
    daily_cap=settings.DAILY_REQUEST_CAP,
)


# ==================== Access code check ====================

def check_access_code(request: Request) -> bool:
    """Check X-Access-Code header if APP_ACCESS_CODE is set."""
    if not settings.APP_ACCESS_CODE:
        return True  # No code required
    code = request.headers.get("X-Access-Code", "")
    return hmac.compare_digest(code, settings.APP_ACCESS_CODE)


# ==================== Security middleware ====================

class SecurityMiddleware(BaseHTTPMiddleware):
    """Combined security middleware for rate limiting and access code."""

    async def dispatch(self, request: Request, call_next: Callable) -> Response:
        path = request.url.path

        # Skip for health check and static files
        if path == "/api/health" or not path.startswith("/api/"):
            return await call_next(request)

        # Access code check
        if not check_access_code(request):
            return JSONResponse(
                status_code= 403,
                content={"detail": "Invalid access code"},
            )

        # Rate limit check
        client_ip = request.client.host if request.client else "unknown"
        if not rate_limiter.check(client_ip):
            return JSONResponse(
                status_code=429,
                content={"detail": "Rate limit exceeded. Please try again later."},
            )

        return await call_next(request)
