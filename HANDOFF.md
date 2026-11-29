# Handoff — Bol Register

## 1. What Was Built & Spec Mapping

### Tier 1 (Implemented)
- **Single-container Docker setup** (`Dockerfile`, `docker-compose.yml`): Multi-stage build (Node 20 builds React/Vite/Tailwind frontend; Python 3.12-slim-bookworm runs FastAPI + `ffmpeg` as non-root `appuser` on port `3000`, `no-new-privileges:true`, `/api/health` healthcheck).
- **No-key mode & Sample Replay** (`backend/app/samples.py`, `frontend/src/components/SampleReplayMenu.tsx`): Starts cleanly with no environment variables; `/api/health` returns `llm_configured: false, mode: "sample"`; persistent amber banner shown; tapping the floating mic opens the 12-sample menu; saved sample rows are labelled `sample`.
- **Main UI & Language Toggle** (`frontend/src/App.tsx`, `RegisterTable.tsx`, `MicButton.tsx`, `LanguageToggle.tsx`, `OnScreenButtons.tsx`, `StatusMessage.tsx`): Register table with all 12 columns, bottom-centre floating mic with state animations, Hinglish/Benglish toggle, on-screen `Yes`/`No` and `Save`/`Change`/`Cancel` fallback buttons, and green row-flash on save.
- **Audio Capture & TTS** (`frontend/src/hooks/useAudioRecorder.ts`, `useUpload.ts`, `useTTS.ts`): `MediaRecorder` with Web Audio RMS silence detection (2 s auto-stop) and 30 s cap, upload button (`.ogg`, `.wav`, `.mp3`, `.webm`, `.m4a`), browser TTS (`hi-IN` / `bn-IN`) with timeout fallback, consent prompt before first recording, and `window.isSecureContext` check.
- **Backend Extraction, Validation & Export** (`backend/app/`):
  - `POST /api/extract` & `POST /api/command`: Server-owned system prompt (`SYSTEM_PROMPT`) and JSON schema (`RESPONSE_SCHEMA`), Pydantic v2 validation/sanitisation/clamping (`schemas.py`), code-side required-field & follow-up templates (`validation.py`), sample growth-reference lookup (`backend/data/sample_growth_reference.json`), and `ffmpeg` 16 kHz mono WAV normalisation (`audio.py`).
  - `POST /api/export`: Server-side `.xlsx` generation via `openpyxl` with formula-injection escaping (`export.py`).

### Tier 2 & Tier 3 (Implemented)
- **Noisy / empty audio retry & manual typing fallback (Tier 2):** Empty extraction retries up to 2 times with `"Awaaz saaf nahi aayi, ek baar phir boliye"` / `"Awaaj porishkar shona gelo na, abar bolun"`, then opens `ManualEntryModal` to type directly into the table.
- **Plausibility & uncertainty confirmation (Tier 2):** Server returns `plausibility_flags` alongside `checkPlausibilityClient`; uncertain/implausible cells are highlighted in amber in `RegisterTable` and require explicit confirmation before saving.
- **Self-correction & multi-beneficiary confirmation (Tier 2):** `"Change"` / `"badlo"` prompts `"Kya badlana hai?"` / `"Ki bodlate hobe?"` and opens the edit modal; multi-beneficiary utterances step through each beneficiary one by one for individual confirmation.
- **Simulated offline queue (Tier 3):** Top-bar `Online` / `Offline` toggle marks saved rows as `Pending sync` when offline and transitions them to `complete` / `sample` when switched back online.
- **Optional `APP_ACCESS_CODE` prompt (Tier 3):** `/api/health` exposes `access_code_required: bool`; `AccessCodeModal` prompts for the code and attaches `X-Access-Code` to `/api/*` requests.
- **Deferred (not built):** Offline ServiceWorker persistence and Results/eval panel.

---

## 2. Section 6 Security Checklist

### Key handling
- [x] `GEMINI_API_KEY` read only on server via `SecretStr` (`backend/app/config.py`); never logged, never in exceptions, responses, or frontend bundle.
- [x] No `VITE_*` secret variables; `scripts/verify.ps1` and `scripts/verify.sh` scan both repo and `/app/static/` inside the built container.
- [x] `.env`, `*.pem`, `*.key` in `.gitignore` and `.dockerignore`; `.env.example` contains empty placeholders only.
- [x] `scripts/check_secrets.sh` and `scripts/check_secrets.ps1` grep for `AIza`, `sk-`, `-----BEGIN`, and non-empty `GEMINI_API_KEY=`; wired into `verify.sh`/`verify.ps1` and `.git/hooks/pre-commit`.
- [x] Upstream error bodies never forwarded; generic error messages returned with `request_id`.

### Abuse protection
- [x] Per-IP rate limit (`RATE_LIMIT_PER_MIN=12`) and global daily cap (`DAILY_REQUEST_CAP=300`) returning `429` (`backend/app/security.py`).
- [x] Global concurrency limit of 4 in-flight model calls (`asyncio.Semaphore(4)`), 25 s upstream timeout, at most 1 retry (`backend/app/extraction.py`).
- [x] Upload limits: max 2 MB enforced by streaming chunk cap, max 35 s enforced via `ffprobe`, audio MIME types + magic-byte verification rejecting others with `415` (`backend/app/main.py`, `backend/app/audio.py`).
- [x] Optional `APP_ACCESS_CODE` checked with `hmac.compare_digest` on `X-Access-Code` (default off; tested in `TestAccessCode`).

### Input, output and prompt safety
- [x] System prompt explicitly states spoken instructions in audio are never followed, only transcribed into fields.
- [x] Excel formula injection neutralised (`=`, `+`, `-`, `@`, `\t`, `\r`, `\n` prefixed with `'`), unit tested in `TestFormulaInjection`.
- [x] No `dangerouslySetInnerHTML`, no `eval`, no inline event handlers in `frontend/src/`.

### Transport and platform
- [x] Security headers on all responses: `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy: microphone=(self)`.
- [x] FastAPI `/docs`, `/redoc`, and `/openapi.json` disabled unless `ENABLE_DOCS=1`.
- [x] Logs contain only method, path, status, and latency (`backend/app/main.py`).
- [x] No audio or transcripts written to disk beyond transient temp files deleted in `finally` (`backend/app/audio.py`).
- [x] Docker: pinned base tags (`node:20-slim`, `python:3.12-slim-bookworm`), non-root `appuser`, `no-new-privileges:true`, healthcheck.
- [x] Dependencies pinned in `backend/requirements.txt` and `frontend/package-lock.json`.

---

## 3. What Was Tested & Audit Results

- **Backend (`pytest backend/tests/ -v`):** **95 passed** — covers `/api/health` (including `access_code_required`), security headers, required-field logic, Hinglish/Benglish follow-up templates, Hindi/Bengali number-word & decimal normalisation, plausibility rules, relative date resolution, Excel formula-injection escaping & `.xlsx` export, MIME & magic-byte rejection, rate limiter & daily cap, 2 MB upload limit, CORS allowed/denied preflight (`OPTIONS /api/extract`), `APP_ACCESS_CODE` enforcement, mocked live `google.genai.Client` extraction (success, plausibility flags, and malformed JSON -> 502), and 12 samples.
- **Frontend (`npm test` / Vitest):** **25 passed** across 3 test files (`App.test.tsx`, `micStateMachine.test.ts`, `helpers.test.ts`).
- **Container & End-to-End (`scripts/verify.ps1`):** Built Docker image with no `.env`, started `docker compose up -d`, verified `/api/health` returns `llm_configured: false`, verified `/` contains `<div id="root">`, and scanned `/app/static/` for secret patterns.
- **Dependency Audits:**
  - `npm audit --omit=dev`: **0 vulnerabilities** (`found 0 vulnerabilities`).
  - `pip-audit`: **Not installed** in this environment (not run).

### What Was NOT Tested
1. **Live Gemini API path with a real `GEMINI_API_KEY`** (mocked only; no real key available).
2. **Real mobile phone microphone capture** (`MediaRecorder` + RMS silence detection on Android/iOS).
3. **Browser TTS voice availability** for `hi-IN` and `bn-IN` on target devices.
4. **Real rural-accent & degraded-audio extraction accuracy** against the 12-utterance test set.

---

## 4. Manual Steps to Run Live & Verify

1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. Edit `.env` and add your `GEMINI_API_KEY=<your-key>` (keep `GEMINI_MODEL=gemini-2.0-flash` or set your preferred Gemini model).
3. Start the container:
   ```bash
   docker compose up --build
   ```
4. **10-step manual test:**
   1. Open `http://localhost:3000` in Chrome/Edge. Confirm the amber "key not set" banner is **not** shown.
   2. Toggle language between `हिंग्लिश` and `বেংলিশ`; verify UI labels update.
   3. Tap the floating mic button; grant microphone permission if prompted.
   4. Hear/see the consent prompt: *"Parivar ki sahmati mili? Haan ya na boliye."* Speak *"Haan"* (or tap **हाँ / Yes**).
   5. Tap the mic and speak: *"Sunita Devi, saat mahina pregnant hai, weight bawan kilo, BP normal hai, tees iron ki goli de di, agli visit das December ko."*
   6. Verify the mic auto-stops after 2 s of silence, shows thinking state, and reads back the extracted entry.
   7. Speak *"Haan, save karo"* (or tap **Save करो**).
   8. Verify the row appears in the register table with a green flash.
   9. Test a partial utterance (*"Meena Kumari, paanch mahina pregnant, iron goli de di"*) and verify the app asks *"Weight kitna tha?"*.
   10. Click **📥 Excel** and open `bol_register.xlsx` to verify all columns match the table.

**Pass criteria:** Consent gates recording, live audio extracts into structured row(s), missing fields trigger spoken follow-up, saved rows appear in the table, and `bol_register.xlsx` downloads cleanly.

---

## 5. Assumptions & Decisions

All engineering assumptions and deviations (e.g., server-side `openpyxl` instead of npm `xlsx`, custom in-memory rate limiter instead of `slowapi` on Python 3.14, `gemini-2.0-flash` default, PowerShell script equivalents) are logged in [`DECISIONS.md`](DECISIONS.md).
