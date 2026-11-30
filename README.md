# Bol Register

**Voice-First Bilingual Home-Visit Register for Anganwadi Workers**  
*Built for the India Runs on Voice Hackathon • Theme: Healthcare Access (Prototype)*

Bol Register enables Anganwadi workers to log maternal and child home visits by speaking naturally in everyday **Hinglish** or **Benglish**, verifying missing details and numbers aloud before saving, and exporting supervisor-ready Excel registers.

---

## Why Bol Register?

Poshan Tracker supports 24 UI languages, yet data entry on small phones remains keyboard-first and field-by-field—forcing frontline workers to juggle physical registers, weighing scales, and nested dropdowns during home visits.

Bol Register adapts the register to how workers actually speak:
1. **Verbal Consent:** Confirms spoken consent (`"Haan"`) hands-free before logging a visit.
2. **One-Sentence Mixed-Language Capture:** Workers speak naturally (e.g., *"Sunita Devi, saat mahina, weight 52, iron goli 30 di"* or *"Raju, dui bochhor, ojon shat point paanch kilo, jor ache"*).
3. **Single-Field Spoken Follow-Up:** If a mandatory field (such as weight or next visit date) is missing, the app asks one targeted question in the same language mix and merges the answer in-place without duplicating rows.
4. **Spoken Read-Back & Named Edits:** Reads extracted details aloud before saving (`Save karo / Badlo / Cancel` or `"Haan, save karo"`). Supports post-save corrections and name spelling fixes (e.g., *"Meena Kumari ka weight 55 kar do"*), requiring a beneficiary name to prevent accidental row overwrites.
5. **Supervisor Review Flags & Excel Export:** Flags unusual child weights or danger symptoms as `Review` (non-diagnostic triage aid) and exports clean `.xlsx` spreadsheets.

---

## Tech Stack & Architecture

- **Frontend:** React, TypeScript, Vite, Web Speech API (`SpeechRecognition` for `hi-IN`/`bn-IN` commands + `speechSynthesis` for script-aware Hindi/Bengali read-back), client-side `.xlsx` export.
- **Backend:** Python, FastAPI, Google GenAI SDK (`google-genai` using a Flash-Lite-class multimodal model with strict Pydantic JSON schemas), `ffmpeg` audio normalization, `openpyxl`.
- **Resilience & Zero-Key Sample Mode:**
  - Client-side `SpeechRecognition` automatically falls back to a 2.5 s audio clip routed to `POST /api/command`, followed by on-screen touch buttons (`Haan / Na`, `Save karo / Badlo / Cancel`).
  - Strict mic locking (`250 ms` post-TTS buffer + echo transcript filtering) prevents the app from capturing its own spoken prompts.
  - Built-in **Sample Mode** (`/api/samples`) replays recorded Hinglish and Benglish visits end-to-end with zero API keys required.

---

## Quick Start

### Option 1: Zero-Key Demo Mode (Docker)

Run the full application with pre-recorded Hinglish and Benglish samples—no API keys needed:

```bash
docker compose up --build