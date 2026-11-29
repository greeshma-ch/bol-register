#!/usr/bin/env python3
"""
Generate pre-recorded MP3 clips for fixed prompts and sample read-backs
into frontend/public/audio/ using Gnani TTS.

Usage (run locally with your key):
    GNANI_API_KEY=your-key python scripts/generate_tts_assets.py
"""

from __future__ import annotations

import hashlib
import json
import os
import sys
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from backend.app.samples import get_samples  # noqa: E402
from backend.app.validation import QUESTIONS  # noqa: E402

AUDIO_DIR = ROOT / "frontend" / "public" / "audio"
MANIFEST_PATH = AUDIO_DIR / "manifest.json"

FIXED_PROMPTS: dict[str, list[str]] = {
    "hinglish": [
        "Parivar ki sahmati mili? Haan ya na boliye.",
        "Awaaz saaf nahi aayi, ek baar phir boliye.",
        "Kya badlana hai?",
        "Register ke liye kuch nahi mila.",
        *QUESTIONS["hinglish"].values(),
    ],
    "benglish": [
        "Poribaar er shommoti peyechen? Haan ba na bolun.",
        "Awaaj porishkar shona gelo na, abar bolun.",
        "Ki bodlate hobe?",
        "Register er jonyo kichhu paowa jay ni.",
        *QUESTIONS["benglish"].values(),
    ],
}


def clip_filename(language: str, text: str) -> str:
    digest = hashlib.sha256(f"{language}:{text}".encode("utf-8")).hexdigest()[:12]
    return f"{language}_{digest}.mp3"


def main() -> int:
    api_key = os.getenv("GNANI_API_KEY", "").strip()
    if not api_key:
        print("Error: GNANI_API_KEY environment variable is not set.", file=sys.stderr)
        return 1

    tts_url = os.getenv("GNANI_TTS_URL", "https://tts.gnani.ai/api/v1/synthesize")
    AUDIO_DIR.mkdir(parents=True, exist_ok=True)

    items: list[tuple[str, str]] = []
    for lang, prompts in FIXED_PROMPTS.items():
        for text in prompts:
            items.append((lang, text))

    for sample in get_samples():
        lang = sample.get("extraction", {}).get("language_mix") or "hinglish"
        if lang not in ("hinglish", "benglish"):
            lang = "hinglish"
        for rec in sample.get("extraction", {}).get("records", []):
            rb = (rec.get("readback_text") or "").strip()
            if rb:
                items.append((lang, rb))

    manifest: dict[str, str] = {}
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }

    with httpx.Client(timeout=20.0) as client:
        for lang, text in items:
            key = f"{lang}:{text}"
            if key in manifest:
                continue
            fname = clip_filename(lang, text)
            out_path = AUDIO_DIR / fname
            lang_code = "bn-IN" if lang == "benglish" else "hi-IN"
            resp = client.post(
                tts_url,
                json={"text": text, "language": lang_code, "format": "mp3"},
                headers=headers,
            )
            resp.raise_for_status()
            out_path.write_bytes(resp.content)
            manifest[key] = f"/audio/{fname}"
            print(f"Generated {fname}")

    MANIFEST_PATH.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"Wrote {len(manifest)} entries to {MANIFEST_PATH}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
