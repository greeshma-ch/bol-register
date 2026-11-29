"""Validation logic: required fields, plausibility, number-word normalisation."""

from __future__ import annotations

import re
from datetime import date, timedelta
from typing import Optional

from .schemas import ExtractionRecord


# ==================== Required fields per category ====================

REQUIRED: dict[str, list[str]] = {
    "pregnant_woman": ["beneficiary_name", "pregnancy_month", "weight_kg", "next_visit_date"],
    "lactating_mother": ["beneficiary_name", "weight_kg"],
    "child_under_6": ["beneficiary_name", "age_months", "weight_kg"],
    "adolescent_girl": ["beneficiary_name", "weight_kg"],
}

# ==================== Follow-up question templates ====================

QUESTIONS: dict[str, dict[str, str]] = {
    "hinglish": {
        "category": "Ye kaun hai: garbhwati, doodh pilane wali maa, ya bachcha?",
        "beneficiary_name": "Naam kya hai?",
        "pregnancy_month": "Kitne mahine ki pregnant hai?",
        "age_months": "Bachche ki umar kitni hai?",
        "weight_kg": "Weight kitna tha?",
        "next_visit_date": "Next visit kab hai?",
    },
    "benglish": {
        "category": "Eta ke: pregnant, dudh khaway ma, na baccha?",
        "beneficiary_name": "Naam ki?",
        "pregnancy_month": "Koto mash pregnant?",
        "age_months": "Bachhar boyosh koto?",
        "weight_kg": "Ojon koto chhilo?",
        "next_visit_date": "Porer visit kobe?",
    },
}


def first_missing(rec: ExtractionRecord) -> Optional[str]:
    """Return the first missing required field, or None."""
    if rec.category is None:
        return "category"
    required = REQUIRED.get(rec.category, [])
    for f in required:
        val = getattr(rec, f, None)
        if val is None or f in rec.uncertain_fields:
            return f
    return None


def get_followup_question(field: str, language: str = "hinglish") -> str:
    """Get the spoken follow-up question for a missing field."""
    lang = language if language in QUESTIONS else "hinglish"
    return QUESTIONS[lang].get(field, "")


# ==================== Number word normalisation ====================

HINDI_NUMBERS: dict[str, int | float] = {
    "ek": 1, "do": 2, "teen": 3, "char": 4, "paanch": 5,
    "chhe": 6, "saat": 7, "aath": 8, "nau": 9, "das": 10,
    "gyarah": 11, "barah": 12, "terah": 13, "chaudah": 14, "pandrah": 15,
    "solah": 16, "satrah": 17, "athaarah": 18, "unees": 19,
    "bees": 20, "ikkees": 21, "bais": 22, "teis": 23, "chaubis": 24,
    "pachchees": 25, "chabbis": 26, "sattais": 27, "atthaais": 28,
    "untees": 29, "tees": 30, "iktees": 31,
    "battis": 32, "taintis": 33, "chauntis": 34, "paintis": 35,
    "chhattis": 36, "saintis": 37, "adtis": 38, "untalis": 39,
    "chalis": 40, "iktalis": 41, "bayalis": 42, "taintalis": 43,
    "chauvalis": 44, "paintalis": 45, "chhiyalis": 46, "saintalis": 47,
    "adtalis": 48, "unchaas": 49,
    "pachaas": 50, "ikyavan": 51, "bawan": 52, "tirpan": 53, "chauvan": 54,
    "pachpan": 55, "chhappan": 56, "sattavan": 57, "athavan": 58, "unsath": 59,
    "saath": 60, "iksath": 61, "basath": 62, "tresath": 63, "chausath": 64,
    "painsath": 65, "chhiyasath": 66, "sadsath": 67, "adsath": 68, "unhattar": 69,
    "sattar": 70, "ikhattar": 71, "bahattar": 72,
}

BENGALI_NUMBERS: dict[str, int | float] = {
    "ek": 1, "dui": 2, "tin": 3, "char": 4, "panch": 5, "paanch": 5,
    "choy": 6, "shat": 7, "aat": 8, "noy": 9, "dosh": 10,
    "egaro": 11, "baro": 12, "tero": 13, "choddo": 14, "ponero": 15,
    "shollo": 16, "shotero": 17, "atharo": 18, "unish": 19,
    "kuri": 20, "ekush": 21, "baish": 22, "teish": 23, "chobbish": 24,
    "ponchish": 25, "chhabbish": 26, "shatash": 27,
    "tirish": 30, "cholish": 40, "ponchash": 50, "bawan": 52,
    "shaath": 60, "sottor": 70,
}


def parse_number_word(word: str, language: str = "hinglish") -> Optional[int | float]:
    """Convert a number word to a numeric value. Returns None if not recognised."""
    w = word.strip().lower()

    # Try direct digit parse
    try:
        if "." in w:
            return float(w)
        return int(w)
    except ValueError:
        pass

    # Try language-specific lookup
    if language == "benglish":
        if w in BENGALI_NUMBERS:
            return BENGALI_NUMBERS[w]
        # Fall through to Hindi as shared words exist
    if w in HINDI_NUMBERS:
        return HINDI_NUMBERS[w]
    if w in BENGALI_NUMBERS:
        return BENGALI_NUMBERS[w]

    return None


def parse_decimal_phrase(phrase: str, language: str = "hinglish") -> Optional[float]:
    """Parse phrases like 'shat point paanch' -> 7.5."""
    parts = re.split(r"\s+point\s+", phrase.strip().lower())
    if len(parts) == 2:
        whole = parse_number_word(parts[0], language)
        frac = parse_number_word(parts[1], language)
        if whole is not None and frac is not None:
            # Handle fractional part: if frac is an integer, treat as decimal digits
            frac_str = str(frac)
            return float(f"{int(whole)}.{frac_str}")
    # Try as a single number
    return parse_number_word(phrase, language)


# ==================== Plausibility checks ====================

def check_plausibility(rec: ExtractionRecord) -> list[str]:
    """Return list of field names with implausible values."""
    flags: list[str] = []
    if rec.weight_kg is not None:
        if rec.weight_kg < 2 or rec.weight_kg > 150:
            flags.append("weight_kg")
    if rec.pregnancy_month is not None:
        if rec.pregnancy_month > 10:
            flags.append("pregnancy_month")
    if rec.age_months is not None:
        if rec.age_months > 72:
            flags.append("age_months")
    if rec.next_visit_date is not None:
        try:
            visit = date.fromisoformat(rec.next_visit_date)
            if visit < date.today():
                flags.append("next_visit_date")
        except ValueError:
            flags.append("next_visit_date")
    return flags


# ==================== Growth reference lookup ====================

import json
from pathlib import Path

_GROWTH_REF_PATH = Path(__file__).parent.parent / "data" / "sample_growth_reference.json"
_growth_ref: Optional[dict] = None


def _load_growth_ref() -> dict:
    global _growth_ref
    if _growth_ref is None:
        if _GROWTH_REF_PATH.exists():
            with open(_GROWTH_REF_PATH) as f:
                _growth_ref = json.load(f)
        else:
            _growth_ref = {}
    return _growth_ref


def check_growth_flag(age_months: Optional[int], weight_kg: Optional[float]) -> Optional[str]:
    """
    Compare weight against sample growth reference.
    Returns 'Review' if below threshold, None otherwise.
    This is a SAMPLE reference, not clinical values.
    """
    if age_months is None or weight_kg is None:
        return None
    ref = _load_growth_ref()
    key = str(age_months)
    if key in ref:
        threshold = ref[key].get("low_weight_kg")
        if threshold is not None and weight_kg < threshold:
            return "Review"
    return None


# ==================== Date resolution helpers ====================

def resolve_relative_date(word: str, today: date, is_future: bool = True) -> Optional[date]:
    """Resolve 'kal', 'parson', 'porshu' etc. relative to today."""
    w = word.strip().lower()
    offsets: dict[str, int] = {
        "kal": 1,       # tomorrow / yesterday
        "parson": 2,    # day after tomorrow / day before yesterday
        "porshu": 2,    # Bengali day after tomorrow
        "tarson": 3,
        "narson": 3,
    }
    if w in offsets:
        delta = offsets[w]
        if is_future:
            return today + timedelta(days=delta)
        else:
            return today - timedelta(days=delta)
    if w == "aaj" or w == "aj":
        return today
    return None
