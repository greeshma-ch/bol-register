# Bol Register (बोल Register)

A voice-first Anganwadi home-visit register prototype built for Hinglish (Hindi-English) and Benglish (Bengali-English) speech.

> **Prototype notice:** The register columns, extraction schema, and `backend/data/sample_growth_reference.json` are illustrative sample placeholders for demonstration only—not official clinical or government register standards.

---

## One-Command Start

```bash
docker compose up --build
```

Open **`http://localhost:3000`** in your browser. No environment variables or `.env` file are required to start.

---

## No-Key Behaviour (Sample Mode)

When `GEMINI_API_KEY` is not set:
- `/api/health` reports `{"status": "ok", "llm_configured": false, "mode": "sample"}`.
- The app displays a persistent amber banner: **"Gemini key not set. Running recorded samples (not live)."**
- Tapping the floating mic button opens the **Replay sample** menu containing the 12 test utterances from `docs/voice_register_prompt_and_tests.md`.
- Selecting a sample plays through the read-back, on-screen confirmation buttons (`Save` / `Change` / `Cancel`), table insertion (labelled `sample`), and `.xlsx` Excel export.

---

## Adding a Live Gemini API Key

1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. Set `GEMINI_API_KEY` (and optionally `GEMINI_MODEL`, default `gemini-2.0-flash`) in `.env`.
3. Restart:
   ```bash
   docker compose up --build
   ```

> **Microphone & Secure Context:** Browser `MediaRecorder` / `getUserMedia` requires a secure context. `http://localhost:3000` qualifies as a secure context, whereas accessing the app over a LAN IP on plain `http://` does not (the app detects `window.isSecureContext === false` and displays a warning). Use HTTPS or `localhost` for live microphone capture.

---

## Architecture

Single-origin container on port `3000` (multi-stage `Dockerfile`):
- **Frontend (`frontend/`):** React 18, TypeScript, Vite, Tailwind CSS. Built into static assets served by FastAPI.
- **Backend (`backend/app/`):** Python 3.12, FastAPI, Pydantic v2, `google-genai`, `openpyxl`, `ffmpeg` (16 kHz mono WAV normalisation).
- **Deterministic logic in code (`validation.py`):** Required fields per beneficiary category, follow-up question templates (`hinglish` / `benglish`), Hindi/Bengali number-word helpers, plausibility checks, and sample growth-reference comparison (`Review` tag for supervisor). The model only extracts JSON; it never decides missing fields or gives medical advice.

### API Endpoints

| Route | Purpose |
|---|---|
| `GET /api/health` | Status and `llm_configured` boolean (`live` \| `sample`) |
| `GET /api/samples` | 12 synthetic sample utterances with expected extractions |
| `POST /api/extract` | Multipart audio (`audio`, `language`, `today`) -> validated records + `missing` + `followup` |
| `POST /api/command` | Multipart audio (`audio`, `language`, `context`) -> `{intent}` |
| `POST /api/export` | JSON rows -> `.xlsx` download |

---

## Security Notes

- `GEMINI_API_KEY` is read server-side only via `SecretStr`; never logged, returned in responses, or bundled into frontend assets.
- Uploads are restricted to audio MIME types, verified by magic bytes, stream-capped at **2 MB**, duration-capped at **35 s** (via `ffprobe`), and normalised with `ffmpeg` (`shell=False`, 10 s timeout, temp files deleted in `finally`).
- Per-IP rate limit (`RATE_LIMIT_PER_MIN=12`), global daily cap (`DAILY_REQUEST_CAP=300`), max 4 concurrent model calls, 25 s upstream timeout with at most 1 retry.
- Excel export neutralises formula-injection prefixes (`=`, `+`, `-`, `@`, `\t`, `\r`, `\n`).
- Security headers (`Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy: microphone=(self)`) on all responses; `/docs` and `/openapi.json` disabled unless `ENABLE_DOCS=1`.
- Optional `APP_ACCESS_CODE` checked via `hmac.compare_digest` on `X-Access-Code`.

---

## Verification

- **Windows (PowerShell):** `powershell -ExecutionPolicy Bypass -File scripts\verify.ps1`
- **Linux / macOS (Bash):** `bash scripts/verify.sh`

Runs backend tests (`pytest`), frontend tests (`vitest`), secret scan (`check_secrets`), Docker build & startup with no `.env`, `/api/health` verification, and built-bundle secret scanning.

---

## Limitations

- Live Gemini extraction, mobile microphone behaviour, Bengali TTS voice availability (`bn-IN`), and rural-accent accuracy have not been tested against a live API key or physical phone in this build.
- Tier 2/3 enhancements (offline queue simulation, multi-beneficiary per-record follow-up loop, and frontend `X-Access-Code` prompt UI) are not included in this Tier 1-focused build; see `HANDOFF.md` for details.
