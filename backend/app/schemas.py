"""Pydantic v2 schemas for extraction and API responses."""

from __future__ import annotations

import re
from typing import Optional

from pydantic import BaseModel, Field, field_validator


class Supplement(BaseModel):
    type: str = Field(..., pattern=r"^(ifa|calcium|take_home_ration|vitamin_a|other)$")
    quantity: Optional[int] = None


class Referral(BaseModel):
    referred: bool = False
    to: Optional[str] = None

    @field_validator("to", mode="before")
    @classmethod
    def sanitize_to(cls, v):
        if v is not None:
            v = _sanitize_string(v, max_len=80)
        return v


class ExtractionRecord(BaseModel):
    beneficiary_name: Optional[str] = None
    category: Optional[str] = None
    pregnancy_month: Optional[int] = None
    age_months: Optional[int] = None
    weight_kg: Optional[float] = None
    height_cm: Optional[float] = None
    bp_status: Optional[str] = None
    symptoms: list[str] = Field(default_factory=list)
    supplements: list[Supplement] = Field(default_factory=list)
    referral: Referral = Field(default_factory=Referral)
    next_visit_date: Optional[str] = None
    uncertain_fields: list[str] = Field(default_factory=list)
    readback_text: str = ""
    is_update: bool = False
    target_hint: Optional[str] = None
    corrected_name: Optional[str] = None

    @field_validator("beneficiary_name", "corrected_name", mode="before")
    @classmethod
    def sanitize_name(cls, v):
        if v is not None:
            v = _sanitize_string(v, max_len=80)
        return v

    @field_validator("category", mode="before")
    @classmethod
    def validate_category(cls, v):
        valid = {"pregnant_woman", "lactating_mother", "child_under_6", "adolescent_girl"}
        if v is not None and v not in valid:
            return None
        return v

    @field_validator("bp_status", mode="before")
    @classmethod
    def validate_bp(cls, v):
        valid = {"normal", "high", "low"}
        if v is not None and v not in valid:
            return None
        return v

    @field_validator("pregnancy_month", mode="before")
    @classmethod
    def clamp_pregnancy_month(cls, v):
        if v is not None:
            v = int(v)
            if v < 1 or v > 12:
                return None
        return v

    @field_validator("age_months", mode="before")
    @classmethod
    def clamp_age_months(cls, v):
        if v is not None:
            v = int(v)
            if v < 0 or v > 120:
                return None
        return v

    @field_validator("weight_kg", mode="before")
    @classmethod
    def clamp_weight(cls, v):
        if v is not None:
            v = float(v)
            if v < 0.1 or v > 200:
                return None
        return v

    @field_validator("height_cm", mode="before")
    @classmethod
    def clamp_height(cls, v):
        if v is not None:
            v = float(v)
            if v < 10 or v > 250:
                return None
        return v

    @field_validator("symptoms", mode="before")
    @classmethod
    def sanitize_symptoms(cls, v):
        if isinstance(v, list):
            return [_sanitize_string(s, max_len=80) for s in v if isinstance(s, str)]
        return []

    @field_validator("readback_text", mode="before")
    @classmethod
    def sanitize_readback(cls, v):
        if v is not None:
            return _sanitize_string(v, max_len=500)
        return ""

    @field_validator("next_visit_date", mode="before")
    @classmethod
    def validate_date_format(cls, v):
        if v is not None:
            # Basic ISO date check
            if not re.match(r"^\d{4}-\d{2}-\d{2}$", str(v)):
                return None
        return v


class ExtractionResponse(BaseModel):
    language_mix: Optional[str] = None
    records: list[ExtractionRecord] = Field(default_factory=list)


class CommandResponse(BaseModel):
    intent: str = "other"


class HealthResponse(BaseModel):
    status: str = "ok"
    llm_configured: bool = False
    tts_configured: bool = False
    mode: str = "sample"
    access_code_required: bool = False


class TTSRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=300)
    language: str = Field(..., pattern=r"^(hinglish|benglish)$")

    @field_validator("text", mode="before")
    @classmethod
    def sanitize_tts_text(cls, v):
        if isinstance(v, str):
            v = _CONTROL_CHAR_RE.sub("", v).strip()
        return v


class MissingFieldInfo(BaseModel):
    record_index: int
    field_name: str
    question: str


class ExtractAPIResponse(BaseModel):
    records: list[ExtractionRecord]
    missing: list[MissingFieldInfo] = Field(default_factory=list)
    followup: Optional[str] = None
    plausibility_flags: dict[int, list[str]] = Field(default_factory=dict)
    detected_language: Optional[str] = None


# --- Helpers ---

_CONTROL_CHAR_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


def _sanitize_string(s: str, max_len: int = 80) -> str:
    """Strip control characters and clamp length."""
    s = _CONTROL_CHAR_RE.sub("", s).strip()
    return s[:max_len]
