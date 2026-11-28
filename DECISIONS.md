# Decisions Log — Bol Register

| # | Decision | Reason | Date |
|---|----------|--------|------|
| 1 | Use `gemini-2.0-flash` as default GEMINI_MODEL | Stable model with audio input support and JSON schema output. Cost-effective for a hackathon prototype. | 2026-11-28 |
| 2 | Generate .xlsx server-side with openpyxl instead of SheetJS in frontend | As noted in build prompt: public npm `xlsx` package has had security advisories. Server-side generation also avoids bundling a large library. | 2026-11-28 |
| 3 | Use `slowapi` for rate limiting | Recommended in build prompt; well-maintained FastAPI-compatible library based on `limits`. | 2026-11-28 |
| 4 | Pin Python base image to `python:3.12-slim-bookworm` | Specific tag for reproducibility; slim variant for smaller image. | 2026-11-28 |
| 5 | Pin Node base image to `node:20-slim` for frontend build stage | LTS version, slim for smaller build layer. | 2026-11-28 |
| 6 | CSP uses 'unsafe-inline' for style-src only | Tailwind and Vite inject styles via style tags. No inline scripts allowed. | 2026-11-28 |
| 7 | PowerShell versions of scripts provided alongside .sh | Windows development environment requires .ps1 versions for local testing. | 2026-11-28 |
| 8 | Use custom in-memory rate limiter instead of slowapi | slowapi not available for Python 3.14. Build prompt allows "a small in-memory limiter you write and test". | 2026-11-28 |
