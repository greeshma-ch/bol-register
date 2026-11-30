#!/usr/bin/env python3
"""
Generate pre-recorded MP3 clips from native-script "speak" strings in
frontend/src/tts_phrases.json (and sample read-backs) into frontend/public/audio/
using Gnani TTS.

Usage (run locally with your key):
    GNANI_API_KEY=your-key python scripts/generate_tts_assets.py
"""

from __future__ import annotations

import hashlib
import json
import os
import sys
from datetime import date, timedelta
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from backend.app.samples import get_samples  # noqa: E402

PHRASES_PATH = ROOT / "frontend" / "src" / "tts_phrases.json"
AUDIO_DIR = ROOT / "frontend" / "public" / "audio"
MANIFEST_PATH = AUDIO_DIR / "manifest.json"


def clip_filename(language: str, speak_text: str) -> str:
    digest = hashlib.sha256(f"{language}:{speak_text}".encode("utf-8")).hexdigest()[:12]
    return f"{language}_{digest}.mp3"


def build_native_sample_readback(rec: dict, lang: str, phrases: dict) -> str:
    """Build native-script read-back matching frontend buildReadbackSpeakText."""
    parts: list[str] = []
    if rec.get("beneficiary_name"):
        parts.append(rec["beneficiary_name"])
    if rec.get("pregnancy_month") is not None:
        m = rec["pregnancy_month"]
        parts.append(f"{m} মাস প্রেগন্যান্ট" if lang == "benglish" else f"{m} महीना प्रेग्नेंट")
    elif rec.get("age_months") is not None:
        a = rec["age_months"]
        parts.append(f"{a} মাস" if lang == "benglish" else f"{a} महीने")
    if rec.get("weight_kg") is not None:
        w = rec["weight_kg"]
        parts.append(f"ওজন {w} কিলো" if lang == "benglish" else f"वज़न {w} किलो")
    if rec.get("height_cm") is not None:
        h = rec["height_cm"]
        parts.append(f"উচ্চতা {h} সেন্টিমিটার" if lang == "benglish" else f"लंबाई {h} सेंटीमीटर")
    if rec.get("bp_status"):
        bp_map = {
            "hinglish": {"normal": "नॉर्मल", "high": "हाई", "low": "लो"},
            "benglish": {"normal": "নর্মাল", "high": "হাই", "low": "লো"},
        }
        bp_val = bp_map[lang].get(rec["bp_status"], rec["bp_status"])
        parts.append(f"বিপি {bp_val}" if lang == "benglish" else f"बीपी {bp_val}")
    if rec.get("symptoms"):
        sym = ", ".join(rec["symptoms"])
        parts.append(f"লক্ষণ: {sym}" if lang == "benglish" else f"लक्षण: {sym}")
    if rec.get("supplements"):
        supp_map = {
            "hinglish": {"ifa": "आईएफए", "calcium": "कैल्शियम", "take_home_ration": "टेक होम राशन", "vitamin_a": "विटामिन ए", "other": "सप्लीमेंट"},
            "benglish": {"ifa": "আইএফএ", "calcium": "ক্যালসিয়াম", "take_home_ration": "টেক হোম রেশন", "vitamin_a": "ভিটামিন এ", "other": "সাপ্লিমেন্ট"},
        }
        supp_items = []
        for s in rec["supplements"]:
            lbl = supp_map[lang].get(s["type"], s["type"])
            supp_items.append(f"{lbl} {s['quantity']}" if s.get("quantity") is not None else lbl)
        parts.append(", ".join(supp_items))
    if rec.get("referral", {}).get("referred"):
        to = rec["referral"].get("to")
        if lang == "benglish":
            parts.append(f"{to} রেফার" if to else "রেফার")
        else:
            parts.append(f"{to} रेफर" if to else "रेफर")

    next_date = rec.get("next_visit_date")
    if next_date is None and rec.get("next_visit_offset_days") is not None:
        next_date = (date.today() + timedelta(days=rec["next_visit_offset_days"])).isoformat()
    if next_date:
        parts.append(f"পরের ভিজিট {next_date}" if lang == "benglish" else f"अगली विज़िट {next_date}")

    closing = phrases[lang]["closing_question"]["speak"]
    body = ", ".join(parts).strip()
    return f"{body}। {closing}" if body else closing


def main() -> int:
    api_key = os.getenv("GNANI_API_KEY", "").strip()
    if not api_key:
        print("Error: GNANI_API_KEY environment variable is not set.", file=sys.stderr)
        return 1

    phrases = json.loads(PHRASES_PATH.read_text(encoding="utf-8"))
    tts_url = os.getenv("GNANI_TTS_URL") or "https://tts.gnani.ai/api/v1/synthesize"
    voice_hinglish = os.getenv("GNANI_VOICE_HINGLISH") or "hi-IN-default"
    voice_benglish = os.getenv("GNANI_VOICE_BENGLISH") or "bn-IN-default"
    AUDIO_DIR.mkdir(parents=True, exist_ok=True)

    items: list[tuple[str, str]] = []
    for lang in ("hinglish", "benglish"):
        for entry in phrases[lang].values():
            speak_text = entry["speak"].strip()
            if speak_text:
                items.append((lang, speak_text))

    for sample in get_samples():
        lang = sample.get("extraction", {}).get("language_mix") or "hinglish"
        if lang not in ("hinglish", "benglish"):
            lang = "hinglish"
        for rec in sample.get("extraction", {}).get("records", []):
            rb_speak = build_native_sample_readback(rec, lang, phrases)
            if rb_speak:
                items.append((lang, rb_speak))

    manifest: dict[str, str] = {}
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }

    with httpx.Client(timeout=20.0) as client:
        for lang, speak_text in items:
            key = f"{lang}:{speak_text}"
            if key in manifest:
                continue
            fname = clip_filename(lang, speak_text)
            out_path = AUDIO_DIR / fname
            lang_code = "bn-IN" if lang == "benglish" else "hi-IN"
            voice = voice_benglish if lang == "benglish" else voice_hinglish
            resp = client.post(
                tts_url,
                json={"text": speak_text, "language": lang_code, "voice": voice, "format": "mp3"},
                headers=headers,
            )
            resp.raise_for_status()
            out_path.write_bytes(resp.content)
            manifest[key] = f"/audio/{fname}"
            print(f"Generated {fname}")

    MANIFEST_PATH.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Wrote {len(manifest)} entries to {MANIFEST_PATH}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
