# Build Plan — Bol Register

## Phase 0: Scaffold ✅ / ⬜
- [ ] Dockerfile (multi-stage)
- [ ] docker-compose.yml
- [ ] Health route `/api/health`
- [ ] Placeholder frontend main screen
- [ ] verify.sh / verify.ps1 green
- [ ] Commit

## Phase 1: Backend
- [ ] schemas.py (pydantic v2)
- [ ] config.py (SecretStr, settings)
- [ ] security.py (middleware, headers, rate limiting)
- [ ] validation.py (required fields, plausibility, number words)
- [ ] extraction.py (model call with mocks)
- [ ] commands.py (consent/confirm/correct)
- [ ] audio.py (ffmpeg normalisation)
- [ ] export.py (openpyxl, formula injection)
- [ ] samples.py (12 test utterances)
- [ ] Backend tests (pytest)
- [ ] Commit

## Phase 2: Frontend shell
- [ ] Table with columns
- [ ] Language toggle
- [ ] No-key banner
- [ ] Sample replay menu
- [ ] On-screen buttons (Yes/No/Save/Change/Cancel)
- [ ] Mic state machine (without real audio)
- [ ] Frontend tests (vitest)
- [ ] Commit

## Phase 3: Audio loop
- [ ] MediaRecorder capture
- [ ] Silence detection (Web Audio RMS)
- [ ] 30s cap
- [ ] Upload tab (.ogg, .wav, .mp3)
- [ ] TTS with fallback
- [ ] Auto-reopen mic after questions
- [ ] Consent step
- [ ] Commit

## Phase 4: Tier 2 & 3 (if time)
- [ ] Noise/retry flows
- [ ] Plausibility confirmation
- [ ] Offline queue simulation
- [ ] Commit

## Phase 5: Security hardening
- [ ] Full section 6 checklist pass
- [ ] CORS section 7 pass
- [ ] Commit

## Phase 6: Documentation
- [ ] README.md (one-command start)
- [ ] Final verify.sh pass
- [ ] HANDOFF.md
- [ ] Commit
