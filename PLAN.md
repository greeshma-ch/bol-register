# Build Plan — Bol Register

## Phase 0: Scaffold ✅
- [x] Dockerfile (multi-stage)
- [x] docker-compose.yml
- [x] Health route `/api/health`
- [x] Placeholder frontend main screen
- [x] verify.sh / verify.ps1 green
- [x] Commit

## Phase 1: Backend ✅
- [x] schemas.py (pydantic v2)
- [x] config.py (SecretStr, settings)
- [x] security.py (middleware, headers, rate limiting)
- [x] validation.py (required fields, plausibility, number words)
- [x] extraction.py (model call with mocks)
- [x] commands.py (consent/confirm/correct)
- [x] audio.py (ffmpeg normalisation)
- [x] export.py (openpyxl, formula injection)
- [x] samples.py (12 test utterances)
- [x] Backend tests (pytest)
- [x] Commit

## Phase 2: Frontend shell ✅
- [x] Table with columns
- [x] Language toggle
- [x] No-key banner
- [x] Sample replay menu
- [x] On-screen buttons (Yes/No/Save/Change/Cancel)
- [x] Mic state machine (without real audio)
- [x] Frontend tests (vitest)
- [x] Commit

## Phase 3: Audio loop ✅
- [x] MediaRecorder capture
- [x] Silence detection (Web Audio RMS)
- [x] 30s cap
- [x] Upload tab (.ogg, .wav, .mp3)
- [x] TTS with fallback
- [x] Auto-reopen mic after questions
- [x] Consent step
- [x] Commit

## Phase 4: Tier 2 & 3 ✅
- [x] Noise/retry flows (Tier 2 — 2 retries then manual typing modal)
- [x] Plausibility confirmation UI (Tier 2 — amber highlighting & confirm prompt)
- [x] Self-correction & multi-beneficiary per-record confirmation (Tier 2)
- [x] Offline queue simulation (`Pending sync` + sync on reconnect) (Tier 3)
- [x] Frontend `X-Access-Code` prompt when `APP_ACCESS_CODE` is set (Tier 3)

## Phase 5: Security hardening ✅
- [x] Full section 6 checklist pass
- [x] CORS section 7 pass
- [x] Commit

## Phase 6: Documentation ✅
- [x] README.md (one-command start)
- [x] Final verify.ps1 pass
- [x] HANDOFF.md
- [x] Commit
