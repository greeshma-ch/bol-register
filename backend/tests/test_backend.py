"""Comprehensive backend tests for Phase 1."""

import io
import json
import struct
import pytest
from datetime import date, timedelta
from unittest.mock import patch, MagicMock, AsyncMock
from fastapi.testclient import TestClient

from backend.app.main import app
from backend.app.schemas import ExtractionRecord, ExtractionResponse, Supplement, Referral
from backend.app.validation import (
    first_missing, get_followup_question, parse_number_word,
    parse_decimal_phrase, check_plausibility, check_growth_flag,
    resolve_relative_date, REQUIRED, QUESTIONS,
)
from backend.app.export import sanitize_cell, export_xlsx
from backend.app.audio import validate_mime_type, verify_magic_bytes, MAX_UPLOAD_BYTES
from backend.app.security import RateLimiter
from backend.app.samples import get_samples, get_sample_by_id


@pytest.fixture
def client():
    from backend.app.security import rate_limiter
    rate_limiter._minute_counts.clear()
    rate_limiter._daily_counts.clear()
    return TestClient(app)


# ==================== Health endpoint ====================

class TestHealth:
    def test_returns_ok(self, client):
        resp = client.get("/api/health")
        assert resp.status_code == 200
        data = resp.json()
        assert data["status"] == "ok"
        assert "llm_configured" in data
        assert "mode" in data

    def test_no_secrets_in_health(self, client):
        resp = client.get("/api/health")
        body = resp.text
        assert "AIza" not in body
        assert "sk-" not in body
        assert "BEGIN" not in body

    def test_security_headers(self, client):
        resp = client.get("/api/health")
        assert resp.headers.get("X-Content-Type-Options") == "nosniff"
        assert resp.headers.get("Referrer-Policy") == "no-referrer"
        assert "microphone" in resp.headers.get("Permissions-Policy", "")
        assert "X-Request-Id" in resp.headers
        assert "Content-Security-Policy" in resp.headers


# ==================== Required field logic ====================

class TestRequiredFields:
    def test_missing_category(self):
        rec = ExtractionRecord(symptoms=[], supplements=[], uncertain_fields=[], readback_text="")
        assert first_missing(rec) == "category"

    def test_pregnant_all_present(self):
        rec = ExtractionRecord(
            beneficiary_name="Test",
            category="pregnant_woman",
            pregnancy_month=7,
            weight_kg=52.0,
            next_visit_date="2026-12-10",
            symptoms=[], supplements=[], uncertain_fields=[], readback_text=""
        )
        assert first_missing(rec) is None

    def test_pregnant_missing_weight(self):
        rec = ExtractionRecord(
            beneficiary_name="Test",
            category="pregnant_woman",
            pregnancy_month=7,
            next_visit_date="2026-12-10",
            symptoms=[], supplements=[], uncertain_fields=[], readback_text=""
        )
        assert first_missing(rec) == "weight_kg"

    def test_pregnant_missing_name(self):
        rec = ExtractionRecord(
            category="pregnant_woman",
            pregnancy_month=7,
            weight_kg=52.0,
            next_visit_date="2026-12-10",
            symptoms=[], supplements=[], uncertain_fields=[], readback_text=""
        )
        assert first_missing(rec) == "beneficiary_name"

    def test_child_missing_age(self):
        rec = ExtractionRecord(
            beneficiary_name="Test",
            category="child_under_6",
            weight_kg=9.0,
            symptoms=[], supplements=[], uncertain_fields=[], readback_text=""
        )
        assert first_missing(rec) == "age_months"

    def test_uncertain_field_treated_as_missing(self):
        rec = ExtractionRecord(
            beneficiary_name="Test",
            category="pregnant_woman",
            pregnancy_month=7,
            weight_kg=50.0,
            next_visit_date="2026-12-10",
            symptoms=[], supplements=[], uncertain_fields=["weight_kg"], readback_text=""
        )
        assert first_missing(rec) == "weight_kg"

    def test_lactating_mother_required(self):
        rec = ExtractionRecord(
            beneficiary_name="Test",
            category="lactating_mother",
            symptoms=[], supplements=[], uncertain_fields=[], readback_text=""
        )
        assert first_missing(rec) == "weight_kg"

    def test_adolescent_girl_required(self):
        rec = ExtractionRecord(
            category="adolescent_girl",
            symptoms=[], supplements=[], uncertain_fields=[], readback_text=""
        )
        assert first_missing(rec) == "beneficiary_name"


# ==================== Follow-up questions ====================

class TestFollowupQuestions:
    def test_hinglish_weight(self):
        q = get_followup_question("weight_kg", "hinglish")
        assert "Weight" in q

    def test_benglish_weight(self):
        q = get_followup_question("weight_kg", "benglish")
        assert "Ojon" in q

    def test_hinglish_category(self):
        q = get_followup_question("category", "hinglish")
        assert "kaun" in q.lower() or "garbhwati" in q.lower()

    def test_unknown_language_falls_back(self):
        q = get_followup_question("weight_kg", "unknown_lang")
        assert q  # Should return hinglish fallback


# ==================== Number word normalisation ====================

class TestNumberWords:
    def test_saat(self):
        assert parse_number_word("saat") == 7

    def test_bawan(self):
        assert parse_number_word("bawan") == 52

    def test_shat_bengali(self):
        assert parse_number_word("shat", "benglish") == 7

    def test_tirish_bengali(self):
        assert parse_number_word("tirish", "benglish") == 30

    def test_paanch(self):
        assert parse_number_word("paanch") == 5

    def test_digit_string(self):
        assert parse_number_word("52") == 52

    def test_float_string(self):
        assert parse_number_word("7.5") == 7.5

    def test_unknown_word(self):
        assert parse_number_word("xyz") is None

    def test_shat_point_paanch(self):
        result = parse_decimal_phrase("shat point paanch", "benglish")
        assert result == 7.5

    def test_saat_point_paanch(self):
        result = parse_decimal_phrase("saat point paanch")
        assert result == 7.5

    def test_das(self):
        assert parse_number_word("das") == 10

    def test_chalis(self):
        assert parse_number_word("chalis") == 40

    def test_pachaas(self):
        assert parse_number_word("pachaas") == 50


# ==================== Plausibility checks ====================

class TestPlausibility:
    def test_weight_too_low(self):
        rec = ExtractionRecord(
            weight_kg=1.0,
            symptoms=[], supplements=[], uncertain_fields=[], readback_text=""
        )
        flags = check_plausibility(rec)
        assert "weight_kg" in flags

    def test_weight_too_high(self):
        rec = ExtractionRecord(
            weight_kg=160.0,
            symptoms=[], supplements=[], uncertain_fields=[], readback_text=""
        )
        flags = check_plausibility(rec)
        assert "weight_kg" in flags

    def test_weight_ok(self):
        rec = ExtractionRecord(
            weight_kg=52.0,
            symptoms=[], supplements=[], uncertain_fields=[], readback_text=""
        )
        flags = check_plausibility(rec)
        assert "weight_kg" not in flags

    def test_pregnancy_month_over_10(self):
        rec = ExtractionRecord(
            pregnancy_month=11,
            symptoms=[], supplements=[], uncertain_fields=[], readback_text=""
        )
        # Note: pregnancy_month validator clamps to None outside 1-12,
        # but plausibility checks value > 10
        # With our validator, 11 is valid (up to 12), so check >10
        flags = check_plausibility(rec)
        assert "pregnancy_month" in flags

    def test_child_age_over_72(self):
        rec = ExtractionRecord(
            age_months=80,
            symptoms=[], supplements=[], uncertain_fields=[], readback_text=""
        )
        flags = check_plausibility(rec)
        assert "age_months" in flags

    def test_next_visit_in_past(self):
        past_date = (date.today() - timedelta(days=5)).isoformat()
        rec = ExtractionRecord(
            next_visit_date=past_date,
            symptoms=[], supplements=[], uncertain_fields=[], readback_text=""
        )
        flags = check_plausibility(rec)
        assert "next_visit_date" in flags


# ==================== Date resolution ====================

class TestDateResolution:
    def test_kal_future(self):
        today = date(2026, 11, 27)
        result = resolve_relative_date("kal", today, is_future=True)
        assert result == date(2026, 11, 28)

    def test_porshu_future(self):
        today = date(2026, 11, 27)
        result = resolve_relative_date("porshu", today, is_future=True)
        assert result == date(2026, 11, 29)

    def test_aaj(self):
        today = date(2026, 11, 27)
        result = resolve_relative_date("aaj", today)
        assert result == today

    def test_unknown_word(self):
        today = date(2026, 11, 27)
        result = resolve_relative_date("unknown", today)
        assert result is None


# ==================== Formula injection ====================

class TestFormulaInjection:
    def test_equals_prefix(self):
        assert sanitize_cell("=cmd|'/C calc'!A0") == "'=cmd|'/C calc'!A0"

    def test_plus_prefix(self):
        assert sanitize_cell("+1234") == "'+1234"

    def test_minus_prefix(self):
        assert sanitize_cell("-1234") == "'-1234"

    def test_at_prefix(self):
        assert sanitize_cell("@SUM(A1)") == "'@SUM(A1)"

    def test_tab_prefix(self):
        assert sanitize_cell("\tcmd") == "'\tcmd"

    def test_cr_prefix(self):
        assert sanitize_cell("\rcmd") == "'\rcmd"

    def test_newline_prefix(self):
        assert sanitize_cell("\ncmd") == "'\ncmd"

    def test_normal_string(self):
        assert sanitize_cell("Sunita Devi") == "Sunita Devi"

    def test_number_passthrough(self):
        assert sanitize_cell(52.0) == 52.0

    def test_none_passthrough(self):
        assert sanitize_cell(None) is None


# ==================== Export ====================

class TestExport:
    def test_export_xlsx_produces_bytes(self):
        rows = [{
            "visit_date": "2026-11-27",
            "name": "Sunita Devi",
            "category": "pregnant_woman",
            "month_age": "7 months (pregnant)",
            "weight_kg": 52.0,
            "status": "complete",
        }]
        result = export_xlsx(rows)
        assert isinstance(result, bytes)
        assert len(result) > 0
        # Check it's a valid XLSX (ZIP) file
        assert result[:2] == b"PK"

    def test_export_xlsx_with_formula_injection_data(self):
        rows = [{"name": "=cmd|'/C calc'!A0", "status": "sample"}]
        result = export_xlsx(rows)
        assert isinstance(result, bytes)


# ==================== MIME type validation ====================

class TestMimeValidation:
    def test_wav_accepted(self):
        assert validate_mime_type("audio/wav") is True

    def test_ogg_accepted(self):
        assert validate_mime_type("audio/ogg") is True

    def test_mp3_accepted(self):
        assert validate_mime_type("audio/mpeg") is True

    def test_webm_accepted(self):
        assert validate_mime_type("audio/webm") is True

    def test_text_rejected(self):
        assert validate_mime_type("text/plain") is False

    def test_image_rejected(self):
        assert validate_mime_type("image/png") is False


# ==================== Magic bytes ====================

class TestMagicBytes:
    def test_wav_magic(self):
        data = b"RIFF" + b"\x00" * 100
        assert verify_magic_bytes(data, "audio/wav") is True

    def test_ogg_magic(self):
        data = b"OggS" + b"\x00" * 100
        assert verify_magic_bytes(data, "audio/ogg") is True

    def test_mp3_magic(self):
        data = b"\xff\xfb" + b"\x00" * 100
        assert verify_magic_bytes(data, "audio/mpeg") is True

    def test_mp3_id3_magic(self):
        data = b"ID3" + b"\x00" * 100
        assert verify_magic_bytes(data, "audio/mpeg") is True

    def test_wrong_magic(self):
        data = b"WRONG" + b"\x00" * 100
        assert verify_magic_bytes(data, "audio/wav") is False

    def test_text_as_audio(self):
        data = b"Hello World this is text" + b"\x00" * 100
        assert verify_magic_bytes(data, "text/plain") is False


# ==================== Rate limiter ====================

class TestRateLimiter:
    def test_allows_under_limit(self):
        limiter = RateLimiter(per_min=5, daily_cap=100)
        for _ in range(5):
            assert limiter.check("127.0.0.1") is True

    def test_blocks_over_per_min(self):
        limiter = RateLimiter(per_min=3, daily_cap=100)
        for _ in range(3):
            limiter.check("127.0.0.1")
        assert limiter.check("127.0.0.1") is False

    def test_different_ips_independent(self):
        limiter = RateLimiter(per_min=2, daily_cap=100)
        limiter.check("1.1.1.1")
        limiter.check("1.1.1.1")
        assert limiter.check("1.1.1.1") is False
        assert limiter.check("2.2.2.2") is True

    def test_daily_cap(self):
        limiter = RateLimiter(per_min=1000, daily_cap=5)
        for _ in range(5):
            assert limiter.check("127.0.0.1") is True
        assert limiter.check("127.0.0.1") is False


# ==================== Upload limits ====================

class TestUploadLimits:
    def test_reject_oversized(self, client):
        # Create a file over 2MB
        large_data = b"RIFF" + b"\x00" * (MAX_UPLOAD_BYTES + 1)
        resp = client.post(
            "/api/extract",
            files={"audio": ("test.wav", io.BytesIO(large_data), "audio/wav")},
            data={"language": "hinglish"},
        )
        assert resp.status_code == 413

    def test_reject_non_audio_mime(self, client):
        resp = client.post(
            "/api/extract",
            files={"audio": ("test.txt", io.BytesIO(b"hello"), "text/plain")},
            data={"language": "hinglish"},
        )
        assert resp.status_code == 415

    def test_reject_wrong_magic(self, client):
        # Send text data with audio MIME type
        resp = client.post(
            "/api/extract",
            files={"audio": ("test.wav", io.BytesIO(b"not audio data at all really truly"), "audio/wav")},
            data={"language": "hinglish"},
        )
        assert resp.status_code == 415


# ==================== CORS ====================

class TestCORS:
    def test_no_cors_by_default(self, client):
        resp = client.options(
            "/api/extract",
            headers={"Origin": "http://evil.com", "Access-Control-Request-Method": "POST"},
        )
        assert "Access-Control-Allow-Origin" not in resp.headers

    def test_cors_with_allowed_origin(self, monkeypatch):
        from fastapi import FastAPI
        from backend.app.config import settings
        from backend.app.main import _add_cors_if_configured

        monkeypatch.setattr(settings, "ALLOWED_ORIGINS", "https://trusted.example.com")
        cors_app = FastAPI()
        _add_cors_if_configured(cors_app)

        @cors_app.post("/api/extract")
        async def _dummy():
            return {"ok": True}

        cors_client = TestClient(cors_app)

        # Allowed origin preflight
        ok_resp = cors_client.options(
            "/api/extract",
            headers={
                "Origin": "https://trusted.example.com",
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "Content-Type,X-Access-Code",
            },
        )
        assert ok_resp.status_code == 200
        assert ok_resp.headers.get("Access-Control-Allow-Origin") == "https://trusted.example.com"
        assert "Origin" in ok_resp.headers.get("Vary", "")

        # Disallowed origin preflight
        bad_resp = cors_client.options(
            "/api/extract",
            headers={
                "Origin": "https://evil.example.com",
                "Access-Control-Request-Method": "POST",
            },
        )
        assert "Access-Control-Allow-Origin" not in bad_resp.headers


# ==================== Samples ====================

class TestSamples:
    def test_get_samples(self, client):
        resp = client.get("/api/samples")
        assert resp.status_code == 200
        data = resp.json()
        assert isinstance(data, list)
        assert len(data) == 12

    def test_sample_structure(self):
        samples = get_samples()
        for s in samples:
            assert "id" in s
            assert "utterance" in s
            assert "extraction" in s
            assert "records" in s["extraction"]

    def test_sample_by_id(self):
        s = get_sample_by_id(1)
        assert s is not None
        assert s["id"] == 1
        assert "Sunita Devi" in s["utterance"]

    def test_sample_missing_id(self):
        s = get_sample_by_id(99)
        assert s is None


# ==================== Growth reference ====================

class TestGrowthReference:
    def test_normal_weight(self):
        flag = check_growth_flag(12, 8.0)
        assert flag is None

    def test_low_weight(self):
        flag = check_growth_flag(12, 6.0)
        assert flag == "Review"

    def test_no_age(self):
        flag = check_growth_flag(None, 8.0)
        assert flag is None

    def test_no_weight(self):
        flag = check_growth_flag(12, None)
        assert flag is None

    def test_unknown_age(self):
        flag = check_growth_flag(99, 10.0)
        assert flag is None


# ==================== Schema validation ====================

class TestSchemaValidation:
    def test_invalid_category_becomes_none(self):
        rec = ExtractionRecord(
            category="invalid_category",
            symptoms=[], supplements=[], uncertain_fields=[], readback_text=""
        )
        assert rec.category is None

    def test_invalid_bp_becomes_none(self):
        rec = ExtractionRecord(
            bp_status="very_high",
            symptoms=[], supplements=[], uncertain_fields=[], readback_text=""
        )
        assert rec.bp_status is None

    def test_weight_out_of_range_becomes_none(self):
        rec = ExtractionRecord(
            weight_kg=500.0,
            symptoms=[], supplements=[], uncertain_fields=[], readback_text=""
        )
        assert rec.weight_kg is None

    def test_name_sanitized(self):
        rec = ExtractionRecord(
            beneficiary_name="Test\x00Name\x01",
            symptoms=[], supplements=[], uncertain_fields=[], readback_text=""
        )
        assert "\x00" not in (rec.beneficiary_name or "")

    def test_name_length_clamped(self):
        long_name = "A" * 200
        rec = ExtractionRecord(
            beneficiary_name=long_name,
            symptoms=[], supplements=[], uncertain_fields=[], readback_text=""
        )
        assert len(rec.beneficiary_name or "") <= 80


# ==================== Mocked extraction ====================

def _make_valid_wav() -> bytes:
    """Create a minimal valid 16 kHz mono PCM WAV (0.1s silence)."""
    import wave
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(16000)
        wf.writeframes(b"\x00\x00" * 1600)
    return buf.getvalue()


class TestMockedExtraction:
    def test_extract_returns_503_without_key(self, client):
        wav_data = _make_valid_wav()
        resp = client.post(
            "/api/extract",
            files={"audio": ("test.wav", io.BytesIO(wav_data), "audio/wav")},
            data={"language": "hinglish"},
        )
        assert resp.status_code == 503

    def test_extract_expected_field_returns_only_single_field(self, client, monkeypatch):
        from pydantic import SecretStr
        from backend.app.config import settings
        monkeypatch.setattr(settings, "GEMINI_API_KEY", SecretStr("fake-test-key"))
        monkeypatch.setattr(settings, "GEMINI_THINKING", "")

        ok_resp = MagicMock()
        ok_resp.text = json.dumps({"weight_kg": 64.0})
        mock_client = MagicMock()
        mock_client.models.generate_content.return_value = ok_resp

        with patch("google.genai.Client", return_value=mock_client):
            wav_data = _make_valid_wav()
            resp = client.post(
                "/api/extract",
                files={"audio": ("ans.wav", io.BytesIO(wav_data), "audio/wav")},
                data={
                    "language": "hinglish",
                    "expected_field": "weight_kg",
                    "beneficiary_name": "Meena Kumari",
                },
            )
        assert resp.status_code == 200
        assert resp.json() == {"field": "weight_kg", "value": 64.0}
        call_cfg = mock_client.models.generate_content.call_args.kwargs["config"]
        assert getattr(call_cfg, "thinking_config", None) is None
        assert "Meena Kumari" in call_cfg.system_instruction
        assert "Ignore names" in call_cfg.system_instruction

    def test_extract_expected_field_handles_unparseable_output_safely(self, client, monkeypatch):
        from pydantic import SecretStr
        from backend.app.config import settings
        monkeypatch.setattr(settings, "GEMINI_API_KEY", SecretStr("fake-test-key"))

        bad_resp = MagicMock()
        bad_resp.text = json.dumps({"weight_kg": "unclear"})
        mock_client = MagicMock()
        mock_client.models.generate_content.return_value = bad_resp

        with patch("google.genai.Client", return_value=mock_client):
            wav_data = _make_valid_wav()
            resp = client.post(
                "/api/extract",
                files={"audio": ("ans.wav", io.BytesIO(wav_data), "audio/wav")},
                data={"language": "hinglish", "expected_field": "weight_kg"},
            )
        assert resp.status_code == 200
        assert resp.json() == {"field": "weight_kg", "value": None}

    def test_extract_expected_field_passes_today_and_rejects_invalid_field(self, client, monkeypatch):
        from pydantic import SecretStr
        from backend.app.config import settings
        monkeypatch.setattr(settings, "GEMINI_API_KEY", SecretStr("fake-test-key"))

        today_str = date.today().isoformat()
        ok_resp = MagicMock()
        ok_resp.text = json.dumps({"next_visit_date": today_str})
        mock_client = MagicMock()
        mock_client.models.generate_content.return_value = ok_resp

        with patch("google.genai.Client", return_value=mock_client):
            wav_data = _make_valid_wav()
            resp = client.post(
                "/api/extract",
                files={"audio": ("ans.wav", io.BytesIO(wav_data), "audio/wav")},
                data={
                    "language": "hinglish",
                    "today": today_str,
                    "expected_field": "next_visit_date",
                },
            )
        assert resp.status_code == 200
        assert resp.json() == {"field": "next_visit_date", "value": today_str}
        call_kwargs = mock_client.models.generate_content.call_args.kwargs
        assert today_str in call_kwargs["config"].system_instruction
        assert today_str in call_kwargs["contents"][1]

        bad_field_resp = client.post(
            "/api/extract",
            files={"audio": ("ans.wav", io.BytesIO(wav_data), "audio/wav")},
            data={"language": "hinglish", "expected_field": "nonexistent_field"},
        )
        assert bad_field_resp.status_code == 422

    def test_extract_returns_detected_language_and_update_patch(self, client, monkeypatch):
        from pydantic import SecretStr
        from backend.app.config import settings
        monkeypatch.setattr(settings, "GEMINI_API_KEY", SecretStr("fake-test-key"))

        ok_resp = MagicMock()
        ok_resp.text = json.dumps({
            "language_mix": "benglish",
            "records": [{
                "beneficiary_name": None,
                "category": None,
                "pregnancy_month": None,
                "age_months": None,
                "weight_kg": None,
                "height_cm": None,
                "bp_status": None,
                "symptoms": ["fever"],
                "supplements": [],
                "referral": {"referred": False, "to": None},
                "next_visit_date": None,
                "uncertain_fields": [],
                "readback_text": "",
                "is_update": True,
                "target_hint": "review",
            }]
        })
        mock_client = MagicMock()
        mock_client.models.generate_content.return_value = ok_resp

        with patch("google.genai.Client", return_value=mock_client):
            wav_data = _make_valid_wav()
            resp = client.post(
                "/api/extract",
                files={"audio": ("upd.wav", io.BytesIO(wav_data), "audio/wav")},
                data={"language": "hinglish"},
            )
        assert resp.status_code == 200
        data = resp.json()
        assert data["detected_language"] == "benglish"
        assert data["records"][0]["is_update"] is True
        assert data["records"][0]["target_hint"] == "review"
        # Update patches must not generate missing-field follow-up questions
        assert data["missing"] == []
        assert data["followup"] is None

    def test_system_prompt_includes_benglish_glossary(self):
        from backend.app.extraction import SYSTEM_PROMPT
        for term in ("gorbhoboti", "shishu", "bori", "ojon", "bochhor", "chhoy", "bish", "trish"):
            assert term in SYSTEM_PROMPT

    def test_extract_expected_field_beneficiary_name(self, client, monkeypatch):
        from pydantic import SecretStr
        from backend.app.config import settings
        monkeypatch.setattr(settings, "GEMINI_API_KEY", SecretStr("fake-test-key"))

        ok_resp = MagicMock()
        ok_resp.text = json.dumps({"beneficiary_name": "Sunita Devi"})
        mock_client = MagicMock()
        mock_client.models.generate_content.return_value = ok_resp

        with patch("google.genai.Client", return_value=mock_client):
            wav_data = _make_valid_wav()
            resp = client.post(
                "/api/extract",
                files={"audio": ("name.wav", io.BytesIO(wav_data), "audio/wav")},
                data={
                    "language": "hinglish",
                    "expected_field": "beneficiary_name",
                },
            )
        assert resp.status_code == 200
        assert resp.json() == {"field": "beneficiary_name", "value": "Sunita Devi"}
        call_kwargs = mock_client.models.generate_content.call_args.kwargs
        assert "Ignore names" not in call_kwargs["config"].system_instruction
        assert "beneficiary_name" in call_kwargs["config"].system_instruction

    def test_extract_update_corrected_name_schema(self, client, monkeypatch):
        from pydantic import SecretStr
        from backend.app.config import settings
        monkeypatch.setattr(settings, "GEMINI_API_KEY", SecretStr("fake-test-key"))

        ok_resp = MagicMock()
        ok_resp.text = json.dumps({
            "language_mix": "hinglish",
            "records": [{
                "beneficiary_name": "Meenu",
                "corrected_name": "Meena",
                "category": None,
                "pregnancy_month": None,
                "age_months": None,
                "weight_kg": None,
                "height_cm": None,
                "bp_status": None,
                "symptoms": [],
                "supplements": [],
                "referral": {"referred": False, "to": None},
                "next_visit_date": None,
                "uncertain_fields": [],
                "readback_text": "",
                "is_update": True,
                "target_hint": "Meenu",
            }]
        })
        mock_client = MagicMock()
        mock_client.models.generate_content.return_value = ok_resp

        with patch("google.genai.Client", return_value=mock_client):
            wav_data = _make_valid_wav()
            resp = client.post(
                "/api/extract",
                files={"audio": ("rename.wav", io.BytesIO(wav_data), "audio/wav")},
                data={"language": "hinglish"},
            )
        assert resp.status_code == 200
        rec = resp.json()["records"][0]
        assert rec["is_update"] is True
        assert rec["beneficiary_name"] == "Meenu"
        assert rec["corrected_name"] == "Meena"

    def test_tts_env_aliases_and_outbound_logging(self, client, monkeypatch, caplog):
        import logging
        from pydantic import SecretStr
        from backend.app.config import _first_env, settings
        from backend.app.tts import clear_tts_cache

        monkeypatch.delenv("GNANI_API_KEY", raising=False)
        monkeypatch.setenv("TTS_API_KEY", "alias-key")
        monkeypatch.delenv("GNANI_TTS_URL", raising=False)
        monkeypatch.setenv("TTS_URL", "https://tts.example.com/v1/tts")
        assert _first_env("GNANI_API_KEY", "GNANI_TTS_API_KEY", "TTS_API_KEY") == "alias-key"
        assert _first_env("GNANI_TTS_URL", "TTS_URL") == "https://tts.example.com/v1/tts"

        clear_tts_cache()
        monkeypatch.setattr(settings, "GNANI_API_KEY", SecretStr("alias-key"))
        monkeypatch.setattr(settings, "GNANI_TTS_URL", "https://tts.example.com/v1/tts")

        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.headers = {"content-type": "audio/mpeg"}
        mock_resp.content = b"ID3-mock-mp3"
        mock_resp.raise_for_status = MagicMock()

        async def mock_post(*args, **kwargs):
            return mock_resp

        with caplog.at_level(logging.INFO, logger="backend.app.tts"):
            with patch("httpx.AsyncClient.post", side_effect=mock_post):
                resp = client.post("/api/tts", json={"text": "ঠিক আছে?", "language": "benglish"})
        assert resp.status_code == 200
        assert "Calling Gnani TTS url=https://tts.example.com/v1/tts lang=bn-IN" in caplog.text

    def test_command_returns_503_without_key(self, client):
        wav_data = _make_valid_wav()
        resp = client.post(
            "/api/command",
            files={"audio": ("test.wav", io.BytesIO(wav_data), "audio/wav")},
            data={"language": "hinglish", "context": "consent"},
        )
        assert resp.status_code == 503

    def test_extract_expected_field_returns_only_single_field(self, client, monkeypatch):
        from pydantic import SecretStr
        from backend.app.config import settings
        monkeypatch.setattr(settings, "GEMINI_API_KEY", SecretStr("fake-test-key"))
        monkeypatch.setattr(settings, "GEMINI_THINKING", "")

        ok_resp = MagicMock()
        ok_resp.text = json.dumps({"weight_kg": 64.0})
        mock_client = MagicMock()
        mock_client.models.generate_content.return_value = ok_resp

        with patch("google.genai.Client", return_value=mock_client):
            wav_data = _make_valid_wav()
            resp = client.post(
                "/api/extract",
                files={"audio": ("ans.wav", io.BytesIO(wav_data), "audio/wav")},
                data={
                    "language": "hinglish",
                    "expected_field": "weight_kg",
                    "beneficiary_name": "Meena Kumari",
                },
            )
        assert resp.status_code == 200
        assert resp.json() == {"field": "weight_kg", "value": 64.0}
        call_cfg = mock_client.models.generate_content.call_args.kwargs["config"]
        assert getattr(call_cfg, "thinking_config", None) is None
        assert "Meena Kumari" in call_cfg.system_instruction
        assert "Ignore names" in call_cfg.system_instruction

    def test_extract_expected_field_handles_unparseable_output_safely(self, client, monkeypatch):
        from pydantic import SecretStr
        from backend.app.config import settings
        monkeypatch.setattr(settings, "GEMINI_API_KEY", SecretStr("fake-test-key"))

        bad_resp = MagicMock()
        bad_resp.text = json.dumps({"weight_kg": "unclear"})
        mock_client = MagicMock()
        mock_client.models.generate_content.return_value = bad_resp

        with patch("google.genai.Client", return_value=mock_client):
            wav_data = _make_valid_wav()
            resp = client.post(
                "/api/extract",
                files={"audio": ("ans.wav", io.BytesIO(wav_data), "audio/wav")},
                data={"language": "hinglish", "expected_field": "weight_kg"},
            )
        assert resp.status_code == 200
        assert resp.json() == {"field": "weight_kg", "value": None}

    def test_extract_expected_field_passes_today_and_rejects_invalid_field(self, client, monkeypatch):
        from pydantic import SecretStr
        from backend.app.config import settings
        monkeypatch.setattr(settings, "GEMINI_API_KEY", SecretStr("fake-test-key"))

        today_str = date.today().isoformat()
        ok_resp = MagicMock()
        ok_resp.text = json.dumps({"next_visit_date": today_str})
        mock_client = MagicMock()
        mock_client.models.generate_content.return_value = ok_resp

        with patch("google.genai.Client", return_value=mock_client):
            wav_data = _make_valid_wav()
            resp = client.post(
                "/api/extract",
                files={"audio": ("ans.wav", io.BytesIO(wav_data), "audio/wav")},
                data={
                    "language": "hinglish",
                    "today": today_str,
                    "expected_field": "next_visit_date",
                },
            )
        assert resp.status_code == 200
        assert resp.json() == {"field": "next_visit_date", "value": today_str}
        call_kwargs = mock_client.models.generate_content.call_args.kwargs
        assert today_str in call_kwargs["config"].system_instruction
        assert today_str in call_kwargs["contents"][1]

        bad_field_resp = client.post(
            "/api/extract",
            files={"audio": ("ans.wav", io.BytesIO(wav_data), "audio/wav")},
            data={"language": "hinglish", "expected_field": "nonexistent_field"},
        )
        assert bad_field_resp.status_code == 422

    def test_extract_returns_detected_language_and_update_patch(self, client, monkeypatch):
        from pydantic import SecretStr
        from backend.app.config import settings
        monkeypatch.setattr(settings, "GEMINI_API_KEY", SecretStr("fake-test-key"))

        ok_resp = MagicMock()
        ok_resp.text = json.dumps({
            "language_mix": "benglish",
            "records": [{
                "beneficiary_name": None,
                "category": None,
                "pregnancy_month": None,
                "age_months": None,
                "weight_kg": None,
                "height_cm": None,
                "bp_status": None,
                "symptoms": ["fever"],
                "supplements": [],
                "referral": {"referred": False, "to": None},
                "next_visit_date": None,
                "uncertain_fields": [],
                "readback_text": "",
                "is_update": True,
                "target_hint": "review",
            }]
        })
        mock_client = MagicMock()
        mock_client.models.generate_content.return_value = ok_resp

        with patch("google.genai.Client", return_value=mock_client):
            wav_data = _make_valid_wav()
            resp = client.post(
                "/api/extract",
                files={"audio": ("upd.wav", io.BytesIO(wav_data), "audio/wav")},
                data={"language": "hinglish"},
            )
        assert resp.status_code == 200
        data = resp.json()
        assert data["detected_language"] == "benglish"
        assert data["records"][0]["is_update"] is True
        assert data["records"][0]["target_hint"] == "review"
        # Update patches must not generate missing-field follow-up questions
        assert data["missing"] == []
        assert data["followup"] is None

    def test_system_prompt_includes_benglish_glossary(self):
        from backend.app.extraction import SYSTEM_PROMPT
        for term in ("gorbhoboti", "shishu", "bori", "ojon", "bochhor", "chhoy", "bish", "trish"):
            assert term in SYSTEM_PROMPT

    def test_extract_expected_field_beneficiary_name(self, client, monkeypatch):
        from pydantic import SecretStr
        from backend.app.config import settings
        monkeypatch.setattr(settings, "GEMINI_API_KEY", SecretStr("fake-test-key"))

        ok_resp = MagicMock()
        ok_resp.text = json.dumps({"beneficiary_name": "Sunita Devi"})
        mock_client = MagicMock()
        mock_client.models.generate_content.return_value = ok_resp

        with patch("google.genai.Client", return_value=mock_client):
            wav_data = _make_valid_wav()
            resp = client.post(
                "/api/extract",
                files={"audio": ("name.wav", io.BytesIO(wav_data), "audio/wav")},
                data={
                    "language": "hinglish",
                    "expected_field": "beneficiary_name",
                },
            )
        assert resp.status_code == 200
        assert resp.json() == {"field": "beneficiary_name", "value": "Sunita Devi"}
        call_kwargs = mock_client.models.generate_content.call_args.kwargs
        assert "Ignore names" not in call_kwargs["config"].system_instruction
        assert "beneficiary_name" in call_kwargs["config"].system_instruction

    def test_extract_update_corrected_name_schema(self, client, monkeypatch):
        from pydantic import SecretStr
        from backend.app.config import settings
        monkeypatch.setattr(settings, "GEMINI_API_KEY", SecretStr("fake-test-key"))

        ok_resp = MagicMock()
        ok_resp.text = json.dumps({
            "language_mix": "hinglish",
            "records": [{
                "beneficiary_name": "Meenu",
                "corrected_name": "Meena",
                "category": None,
                "pregnancy_month": None,
                "age_months": None,
                "weight_kg": None,
                "height_cm": None,
                "bp_status": None,
                "symptoms": [],
                "supplements": [],
                "referral": {"referred": False, "to": None},
                "next_visit_date": None,
                "uncertain_fields": [],
                "readback_text": "",
                "is_update": True,
                "target_hint": "Meenu",
            }]
        })
        mock_client = MagicMock()
        mock_client.models.generate_content.return_value = ok_resp

        with patch("google.genai.Client", return_value=mock_client):
            wav_data = _make_valid_wav()
            resp = client.post(
                "/api/extract",
                files={"audio": ("rename.wav", io.BytesIO(wav_data), "audio/wav")},
                data={"language": "hinglish"},
            )
        assert resp.status_code == 200
        rec = resp.json()["records"][0]
        assert rec["is_update"] is True
        assert rec["beneficiary_name"] == "Meenu"
        assert rec["corrected_name"] == "Meena"

    def test_tts_env_aliases_and_outbound_logging(self, client, monkeypatch, caplog):
        import logging
        from pydantic import SecretStr
        from backend.app.config import _first_env, settings
        from backend.app.tts import clear_tts_cache

        monkeypatch.delenv("GNANI_API_KEY", raising=False)
        monkeypatch.setenv("TTS_API_KEY", "alias-key")
        monkeypatch.delenv("GNANI_TTS_URL", raising=False)
        monkeypatch.setenv("TTS_URL", "https://tts.example.com/v1/tts")
        assert _first_env("GNANI_API_KEY", "GNANI_TTS_API_KEY", "TTS_API_KEY") == "alias-key"
        assert _first_env("GNANI_TTS_URL", "TTS_URL") == "https://tts.example.com/v1/tts"

        clear_tts_cache()
        monkeypatch.setattr(settings, "GNANI_API_KEY", SecretStr("alias-key"))
        monkeypatch.setattr(settings, "GNANI_TTS_URL", "https://tts.example.com/v1/tts")

        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.headers = {"content-type": "audio/mpeg"}
        mock_resp.content = b"ID3-mock-mp3"
        mock_resp.raise_for_status = MagicMock()

        async def mock_post(*args, **kwargs):
            return mock_resp

        with caplog.at_level(logging.INFO, logger="backend.app.tts"):
            with patch("httpx.AsyncClient.post", side_effect=mock_post):
                resp = client.post("/api/tts", json={"text": "ঠিক আছে?", "language": "benglish"})
        assert resp.status_code == 200
        assert "Calling Gnani TTS url=https://tts.example.com/v1/tts lang=bn-IN" in caplog.text

    def test_extract_live_mocked_success(self, client, monkeypatch):
        from pydantic import SecretStr
        from backend.app.config import settings
        monkeypatch.setattr(settings, "GEMINI_API_KEY", SecretStr("fake-test-key"))

        mock_resp = MagicMock()
        mock_resp.text = json.dumps({
            "language_mix": "hinglish",
            "records": [{
                "beneficiary_name": "Meena Kumari",
                "category": "pregnant_woman",
                "pregnancy_month": 5,
                "age_months": None,
                "weight_kg": None,
                "height_cm": None,
                "bp_status": None,
                "symptoms": [],
                "supplements": [{"type": "ifa", "quantity": None}],
                "referral": {"referred": False, "to": None},
                "next_visit_date": None,
                "uncertain_fields": [],
                "readback_text": "Meena Kumari, paanch mahina pregnant."
            }]
        })
        mock_client = MagicMock()
        mock_client.models.generate_content.return_value = mock_resp

        with patch("google.genai.Client", return_value=mock_client):
            wav_data = _make_valid_wav()
            resp = client.post(
                "/api/extract",
                files={"audio": ("test.wav", io.BytesIO(wav_data), "audio/wav")},
                data={"language": "hinglish", "today": date.today().isoformat()},
            )
        assert resp.status_code == 200
        data = resp.json()
        assert len(data["records"]) == 1
        assert data["records"][0]["beneficiary_name"] == "Meena Kumari"
        assert data["followup"] == "Weight kitna tha?"

    def test_extract_live_mocked_malformed_rejected(self, client, monkeypatch):
        from pydantic import SecretStr
        from backend.app.config import settings
        monkeypatch.setattr(settings, "GEMINI_API_KEY", SecretStr("fake-test-key"))

        mock_resp = MagicMock()
        mock_resp.text = "NOT VALID JSON {{"
        mock_client = MagicMock()
        mock_client.models.generate_content.return_value = mock_resp

        with patch("google.genai.Client", return_value=mock_client):
            wav_data = _make_valid_wav()
            resp = client.post(
                "/api/extract",
                files={"audio": ("test.wav", io.BytesIO(wav_data), "audio/wav")},
                data={"language": "hinglish"},
            )
        assert resp.status_code == 502
        assert "NOT VALID JSON" not in resp.text

    def test_extract_live_mocked_plausibility_flag(self, client, monkeypatch):
        from pydantic import SecretStr
        from backend.app.config import settings
        monkeypatch.setattr(settings, "GEMINI_API_KEY", SecretStr("fake-test-key"))

        mock_resp = MagicMock()
        mock_resp.text = json.dumps({
            "language_mix": "hinglish",
            "records": [{
                "beneficiary_name": "Kavita",
                "category": "pregnant_woman",
                "pregnancy_month": 8,
                "age_months": None,
                "weight_kg": 1.0,
                "height_cm": None,
                "bp_status": None,
                "symptoms": [],
                "supplements": [],
                "referral": {"referred": False, "to": None},
                "next_visit_date": "2026-12-20",
                "uncertain_fields": [],
                "readback_text": "Kavita, weight 1 kilo."
            }]
        })
        mock_client = MagicMock()
        mock_client.models.generate_content.return_value = mock_resp

        with patch("google.genai.Client", return_value=mock_client):
            wav_data = _make_valid_wav()
            resp = client.post(
                "/api/extract",
                files={"audio": ("test.wav", io.BytesIO(wav_data), "audio/wav")},
                data={"language": "hinglish", "today": date.today().isoformat()},
            )
        assert resp.status_code == 200
        data = resp.json()
        assert "weight_kg" in data["plausibility_flags"]["0"]


# ==================== Access code ====================

class TestAccessCode:
    def test_access_code_enforced_when_set(self, client, monkeypatch):
        from backend.app.config import settings
        monkeypatch.setattr(settings, "APP_ACCESS_CODE", "secret-123")

        # Health endpoint remains accessible
        assert client.get("/api/health").status_code == 200

        # /api/samples without code -> 403
        assert client.get("/api/samples").status_code == 403
        # Wrong code -> 403
        assert client.get("/api/samples", headers={"X-Access-Code": "wrong"}).status_code == 403
        # Correct code -> 200
        assert client.get("/api/samples", headers={"X-Access-Code": "secret-123"}).status_code == 200


# ==================== Export endpoint ====================

class TestExportEndpoint:
    def test_export_returns_xlsx(self, client):
        rows = [{"visit_date": "2026-11-27", "name": "Test", "status": "sample"}]
        resp = client.post("/api/export", json={"rows": rows})
        assert resp.status_code == 200
        assert "spreadsheetml" in resp.headers.get("content-type", "")

    def test_export_empty_rows(self, client):
        resp = client.post("/api/export", json={"rows": []})
        assert resp.status_code == 200


# ==================== Optional Gnani TTS ====================

class TestTTS:
    def test_health_includes_tts_configured_false(self, client):
        resp = client.get("/api/health")
        assert resp.status_code == 200
        assert resp.json()["tts_configured"] is False

    def test_tts_returns_503_without_key(self, client):
        resp = client.post("/api/tts", json={"text": "Namaste", "language": "hinglish"})
        assert resp.status_code == 503

    def test_extract_expected_field_returns_only_single_field(self, client, monkeypatch):
        from pydantic import SecretStr
        from backend.app.config import settings
        monkeypatch.setattr(settings, "GEMINI_API_KEY", SecretStr("fake-test-key"))
        monkeypatch.setattr(settings, "GEMINI_THINKING", "")

        ok_resp = MagicMock()
        ok_resp.text = json.dumps({"weight_kg": 64.0})
        mock_client = MagicMock()
        mock_client.models.generate_content.return_value = ok_resp

        with patch("google.genai.Client", return_value=mock_client):
            wav_data = _make_valid_wav()
            resp = client.post(
                "/api/extract",
                files={"audio": ("ans.wav", io.BytesIO(wav_data), "audio/wav")},
                data={
                    "language": "hinglish",
                    "expected_field": "weight_kg",
                    "beneficiary_name": "Meena Kumari",
                },
            )
        assert resp.status_code == 200
        assert resp.json() == {"field": "weight_kg", "value": 64.0}
        call_cfg = mock_client.models.generate_content.call_args.kwargs["config"]
        assert getattr(call_cfg, "thinking_config", None) is None
        assert "Meena Kumari" in call_cfg.system_instruction
        assert "Ignore names" in call_cfg.system_instruction

    def test_extract_expected_field_handles_unparseable_output_safely(self, client, monkeypatch):
        from pydantic import SecretStr
        from backend.app.config import settings
        monkeypatch.setattr(settings, "GEMINI_API_KEY", SecretStr("fake-test-key"))

        bad_resp = MagicMock()
        bad_resp.text = json.dumps({"weight_kg": "unclear"})
        mock_client = MagicMock()
        mock_client.models.generate_content.return_value = bad_resp

        with patch("google.genai.Client", return_value=mock_client):
            wav_data = _make_valid_wav()
            resp = client.post(
                "/api/extract",
                files={"audio": ("ans.wav", io.BytesIO(wav_data), "audio/wav")},
                data={"language": "hinglish", "expected_field": "weight_kg"},
            )
        assert resp.status_code == 200
        assert resp.json() == {"field": "weight_kg", "value": None}

    def test_extract_expected_field_passes_today_and_rejects_invalid_field(self, client, monkeypatch):
        from pydantic import SecretStr
        from backend.app.config import settings
        monkeypatch.setattr(settings, "GEMINI_API_KEY", SecretStr("fake-test-key"))

        today_str = date.today().isoformat()
        ok_resp = MagicMock()
        ok_resp.text = json.dumps({"next_visit_date": today_str})
        mock_client = MagicMock()
        mock_client.models.generate_content.return_value = ok_resp

        with patch("google.genai.Client", return_value=mock_client):
            wav_data = _make_valid_wav()
            resp = client.post(
                "/api/extract",
                files={"audio": ("ans.wav", io.BytesIO(wav_data), "audio/wav")},
                data={
                    "language": "hinglish",
                    "today": today_str,
                    "expected_field": "next_visit_date",
                },
            )
        assert resp.status_code == 200
        assert resp.json() == {"field": "next_visit_date", "value": today_str}
        call_kwargs = mock_client.models.generate_content.call_args.kwargs
        assert today_str in call_kwargs["config"].system_instruction
        assert today_str in call_kwargs["contents"][1]

        bad_field_resp = client.post(
            "/api/extract",
            files={"audio": ("ans.wav", io.BytesIO(wav_data), "audio/wav")},
            data={"language": "hinglish", "expected_field": "nonexistent_field"},
        )
        assert bad_field_resp.status_code == 422

    def test_extract_returns_detected_language_and_update_patch(self, client, monkeypatch):
        from pydantic import SecretStr
        from backend.app.config import settings
        monkeypatch.setattr(settings, "GEMINI_API_KEY", SecretStr("fake-test-key"))

        ok_resp = MagicMock()
        ok_resp.text = json.dumps({
            "language_mix": "benglish",
            "records": [{
                "beneficiary_name": None,
                "category": None,
                "pregnancy_month": None,
                "age_months": None,
                "weight_kg": None,
                "height_cm": None,
                "bp_status": None,
                "symptoms": ["fever"],
                "supplements": [],
                "referral": {"referred": False, "to": None},
                "next_visit_date": None,
                "uncertain_fields": [],
                "readback_text": "",
                "is_update": True,
                "target_hint": "review",
            }]
        })
        mock_client = MagicMock()
        mock_client.models.generate_content.return_value = ok_resp

        with patch("google.genai.Client", return_value=mock_client):
            wav_data = _make_valid_wav()
            resp = client.post(
                "/api/extract",
                files={"audio": ("upd.wav", io.BytesIO(wav_data), "audio/wav")},
                data={"language": "hinglish"},
            )
        assert resp.status_code == 200
        data = resp.json()
        assert data["detected_language"] == "benglish"
        assert data["records"][0]["is_update"] is True
        assert data["records"][0]["target_hint"] == "review"
        # Update patches must not generate missing-field follow-up questions
        assert data["missing"] == []
        assert data["followup"] is None

    def test_system_prompt_includes_benglish_glossary(self):
        from backend.app.extraction import SYSTEM_PROMPT
        for term in ("gorbhoboti", "shishu", "bori", "ojon", "bochhor", "chhoy", "bish", "trish"):
            assert term in SYSTEM_PROMPT

    def test_extract_expected_field_beneficiary_name(self, client, monkeypatch):
        from pydantic import SecretStr
        from backend.app.config import settings
        monkeypatch.setattr(settings, "GEMINI_API_KEY", SecretStr("fake-test-key"))

        ok_resp = MagicMock()
        ok_resp.text = json.dumps({"beneficiary_name": "Sunita Devi"})
        mock_client = MagicMock()
        mock_client.models.generate_content.return_value = ok_resp

        with patch("google.genai.Client", return_value=mock_client):
            wav_data = _make_valid_wav()
            resp = client.post(
                "/api/extract",
                files={"audio": ("name.wav", io.BytesIO(wav_data), "audio/wav")},
                data={
                    "language": "hinglish",
                    "expected_field": "beneficiary_name",
                },
            )
        assert resp.status_code == 200
        assert resp.json() == {"field": "beneficiary_name", "value": "Sunita Devi"}
        call_kwargs = mock_client.models.generate_content.call_args.kwargs
        assert "Ignore names" not in call_kwargs["config"].system_instruction
        assert "beneficiary_name" in call_kwargs["config"].system_instruction

    def test_extract_update_corrected_name_schema(self, client, monkeypatch):
        from pydantic import SecretStr
        from backend.app.config import settings
        monkeypatch.setattr(settings, "GEMINI_API_KEY", SecretStr("fake-test-key"))

        ok_resp = MagicMock()
        ok_resp.text = json.dumps({
            "language_mix": "hinglish",
            "records": [{
                "beneficiary_name": "Meenu",
                "corrected_name": "Meena",
                "category": None,
                "pregnancy_month": None,
                "age_months": None,
                "weight_kg": None,
                "height_cm": None,
                "bp_status": None,
                "symptoms": [],
                "supplements": [],
                "referral": {"referred": False, "to": None},
                "next_visit_date": None,
                "uncertain_fields": [],
                "readback_text": "",
                "is_update": True,
                "target_hint": "Meenu",
            }]
        })
        mock_client = MagicMock()
        mock_client.models.generate_content.return_value = ok_resp

        with patch("google.genai.Client", return_value=mock_client):
            wav_data = _make_valid_wav()
            resp = client.post(
                "/api/extract",
                files={"audio": ("rename.wav", io.BytesIO(wav_data), "audio/wav")},
                data={"language": "hinglish"},
            )
        assert resp.status_code == 200
        rec = resp.json()["records"][0]
        assert rec["is_update"] is True
        assert rec["beneficiary_name"] == "Meenu"
        assert rec["corrected_name"] == "Meena"

    def test_tts_env_aliases_and_outbound_logging(self, client, monkeypatch, caplog):
        import logging
        from pydantic import SecretStr
        from backend.app.config import _first_env, settings
        from backend.app.tts import clear_tts_cache

        monkeypatch.delenv("GNANI_API_KEY", raising=False)
        monkeypatch.setenv("TTS_API_KEY", "alias-key")
        monkeypatch.delenv("GNANI_TTS_URL", raising=False)
        monkeypatch.setenv("TTS_URL", "https://tts.example.com/v1/tts")
        assert _first_env("GNANI_API_KEY", "GNANI_TTS_API_KEY", "TTS_API_KEY") == "alias-key"
        assert _first_env("GNANI_TTS_URL", "TTS_URL") == "https://tts.example.com/v1/tts"

        clear_tts_cache()
        monkeypatch.setattr(settings, "GNANI_API_KEY", SecretStr("alias-key"))
        monkeypatch.setattr(settings, "GNANI_TTS_URL", "https://tts.example.com/v1/tts")

        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.headers = {"content-type": "audio/mpeg"}
        mock_resp.content = b"ID3-mock-mp3"
        mock_resp.raise_for_status = MagicMock()

        async def mock_post(*args, **kwargs):
            return mock_resp

        with caplog.at_level(logging.INFO, logger="backend.app.tts"):
            with patch("httpx.AsyncClient.post", side_effect=mock_post):
                resp = client.post("/api/tts", json={"text": "ঠিক আছে?", "language": "benglish"})
        assert resp.status_code == 200
        assert "Calling Gnani TTS url=https://tts.example.com/v1/tts lang=bn-IN" in caplog.text

    def test_tts_rejects_text_over_300_chars(self, client):
        resp = client.post("/api/tts", json={"text": "a" * 301, "language": "hinglish"})
        assert resp.status_code == 422

    def test_tts_rejects_invalid_language(self, client):
        resp = client.post("/api/tts", json={"text": "Hello", "language": "french"})
        assert resp.status_code == 422

    def test_tts_enforces_access_code(self, client, monkeypatch):
        from backend.app.config import settings
        monkeypatch.setattr(settings, "APP_ACCESS_CODE", "code-999")
        resp = client.post("/api/tts", json={"text": "Hello", "language": "hinglish"})
        assert resp.status_code == 403

    def test_tts_mocked_success_and_memory_cache(self, client, monkeypatch, caplog):
        from pydantic import SecretStr
        from backend.app.config import settings
        from backend.app.tts import clear_tts_cache

        clear_tts_cache()
        monkeypatch.setattr(settings, "GNANI_API_KEY", SecretStr("fake-gnani-secret"))

        mock_http_resp = MagicMock()
        mock_http_resp.content = b"ID3-fake-mp3-bytes"
        mock_http_resp.headers = {"content-type": "audio/mpeg"}
        mock_http_resp.raise_for_status = MagicMock()

        mock_post = AsyncMock(return_value=mock_http_resp)

        with patch("httpx.AsyncClient.post", mock_post):
            with caplog.at_level("INFO"):
                r1 = client.post("/api/tts", json={"text": "Sunita Devi, 52 kilo", "language": "hinglish"})
                r2 = client.post("/api/tts", json={"text": "Sunita Devi, 52 kilo", "language": "hinglish"})

        assert r1.status_code == 200
        assert r1.content == b"ID3-fake-mp3-bytes"
        assert r1.headers.get("content-type", "").startswith("audio/mpeg")
        assert r2.status_code == 200
        assert r2.content == b"ID3-fake-mp3-bytes"
        # In-memory cache hit: upstream called only once
        assert mock_post.call_count == 1
        # Never log text or API key
        assert "Sunita Devi" not in caplog.text
        assert "fake-gnani-secret" not in caplog.text

    def test_tts_mocked_upstream_error_no_body_leak(self, client, monkeypatch):
        import httpx
        from pydantic import SecretStr
        from backend.app.config import settings
        from backend.app.tts import clear_tts_cache

        clear_tts_cache()
        monkeypatch.setattr(settings, "GNANI_API_KEY", SecretStr("fake-gnani-secret"))

        err_resp = httpx.Response(500, text="SECRET_UPSTREAM_BODY")
        mock_post = AsyncMock(
            side_effect=httpx.HTTPStatusError("err", request=MagicMock(), response=err_resp)
        )

        with patch("httpx.AsyncClient.post", mock_post):
            resp = client.post("/api/tts", json={"text": "Test", "language": "benglish"})

        assert resp.status_code == 502
        assert "SECRET_UPSTREAM_BODY" not in resp.text

    def test_tts_logs_upstream_status_and_body_on_http_error(self, client, monkeypatch, caplog):
        import httpx
        from pydantic import SecretStr
        from backend.app.config import settings
        from backend.app.tts import clear_tts_cache

        clear_tts_cache()
        monkeypatch.setattr(settings, "GNANI_API_KEY", SecretStr("fake-gnani-secret"))

        err_resp = httpx.Response(401, text="INVALID_VOICE_OR_TOKEN")
        mock_post = AsyncMock(
            side_effect=httpx.HTTPStatusError("err", request=MagicMock(), response=err_resp)
        )

        with patch("httpx.AsyncClient.post", mock_post):
            with caplog.at_level("WARNING"):
                resp = client.post("/api/tts", json={"text": "SecretText", "language": "hinglish"})

        assert resp.status_code == 502
        assert "status=401" in caplog.text
        assert "INVALID_VOICE_OR_TOKEN" in caplog.text
        assert "SecretText" not in caplog.text
        assert "fake-gnani-secret" not in caplog.text

    def test_tts_uses_configured_voice_per_language(self, client, monkeypatch):
        from pydantic import SecretStr
        from backend.app.config import settings
        from backend.app.tts import clear_tts_cache

        clear_tts_cache()
        monkeypatch.setattr(settings, "GNANI_API_KEY", SecretStr("fake-gnani-secret"))
        monkeypatch.setattr(settings, "GNANI_VOICE_HINGLISH", "hi-voice-1")
        monkeypatch.setattr(settings, "GNANI_VOICE_BENGLISH", "bn-voice-2")

        mock_http_resp = MagicMock()
        mock_http_resp.content = b"ID3-mp3"
        mock_http_resp.headers = {"content-type": "audio/mpeg"}
        mock_http_resp.raise_for_status = MagicMock()
        mock_post = AsyncMock(return_value=mock_http_resp)

        with patch("httpx.AsyncClient.post", mock_post):
            r_hi = client.post("/api/tts", json={"text": "Namaste", "language": "hinglish"})
            r_bn = client.post("/api/tts", json={"text": "Nomoshkar", "language": "benglish"})

        assert r_hi.status_code == 200
        assert r_bn.status_code == 200
        assert mock_post.call_count == 2
        assert mock_post.call_args_list[0].kwargs["json"]["voice"] == "hi-voice-1"
        assert mock_post.call_args_list[1].kwargs["json"]["voice"] == "bn-voice-2"

    def test_tts_omits_voice_when_unset_and_includes_model_when_set(self, client, monkeypatch):
        from pydantic import SecretStr
        from backend.app.config import settings
        from backend.app.tts import clear_tts_cache

        clear_tts_cache()
        monkeypatch.setattr(settings, "GNANI_API_KEY", SecretStr("fake-gnani-secret"))
        monkeypatch.setattr(settings, "GNANI_TTS_MODEL", "vachana-tts-v1")
        monkeypatch.setattr(settings, "GNANI_VOICE_HINGLISH", "")
        monkeypatch.setattr(settings, "GNANI_VOICE_BENGLISH", "")

        # Health must report tts_configured: true even with voice unset
        h = client.get("/api/health").json()
        assert h["tts_configured"] is True

        mock_http_resp = MagicMock()
        mock_http_resp.content = b"ID3-mp3"
        mock_http_resp.headers = {"content-type": "audio/mpeg"}
        mock_http_resp.raise_for_status = MagicMock()
        mock_post = AsyncMock(return_value=mock_http_resp)

        with patch("httpx.AsyncClient.post", mock_post):
            resp = client.post("/api/tts", json={"text": "नमस्ते", "language": "hinglish"})

        assert resp.status_code == 200
        sent_payload = mock_post.call_args.kwargs["json"]
        sent_headers = mock_post.call_args.kwargs["headers"]
        assert sent_headers["X-API-Key-ID"] == "fake-gnani-secret"
        assert "Authorization" not in sent_headers
        assert "voice" not in sent_payload
        assert sent_payload["model"] == "vachana-tts-v1"

    def test_tts_strips_quotes_from_api_key_and_supports_header_override(self, client, monkeypatch):
        from pydantic import SecretStr
        from backend.app.config import settings
        from backend.app.tts import clear_tts_cache

        clear_tts_cache()
        monkeypatch.setattr(settings, "GNANI_API_KEY", SecretStr('  "quoted-gnani-key"  '))
        monkeypatch.setattr(settings, "GNANI_TTS_AUTH_HEADER", "X-API-Key-ID")

        mock_http_resp = MagicMock()
        mock_http_resp.status_code = 200
        mock_http_resp.content = b"ID3-mp3"
        mock_http_resp.headers = {"content-type": "audio/mpeg"}
        mock_http_resp.raise_for_status = MagicMock()
        mock_post = AsyncMock(return_value=mock_http_resp)

        with patch("httpx.AsyncClient.post", mock_post):
            resp = client.post("/api/tts", json={"text": "नमस्ते", "language": "hinglish"})

        assert resp.status_code == 200
        sent_headers = mock_post.call_args.kwargs["headers"]
        assert sent_headers["X-API-Key-ID"] == "quoted-gnani-key"

    def test_tts_retries_with_vachana_defaults_on_422(self, client, monkeypatch):
        from pydantic import SecretStr
        from backend.app.config import settings
        from backend.app.tts import clear_tts_cache

        clear_tts_cache()
        monkeypatch.setattr(settings, "GNANI_API_KEY", SecretStr("fake-gnani-secret"))
        monkeypatch.setattr(settings, "GNANI_TTS_MODEL", "")
        monkeypatch.setattr(settings, "GNANI_VOICE_HINGLISH", "")

        resp_422 = MagicMock()
        resp_422.status_code = 422
        resp_422.text = "missing speaker/model"

        resp_200 = MagicMock()
        resp_200.status_code = 200
        resp_200.content = b"ID3-mp3"
        resp_200.headers = {"content-type": "audio/mpeg"}
        resp_200.raise_for_status = MagicMock()

        mock_post = AsyncMock(side_effect=[resp_422, resp_200])
        with patch("httpx.AsyncClient.post", mock_post):
            resp = client.post("/api/tts", json={"text": "नमस्ते", "language": "hinglish"})

        assert resp.status_code == 200
        assert mock_post.call_count == 2
        retry_payload = mock_post.call_args_list[1].kwargs["json"]
        assert retry_payload["model"] == "timbre-v2.5"
        assert retry_payload["voice"] == "Nalini"
        assert retry_payload["speaker"] == "Nalini"

    def test_tts_empty_after_quote_strip_returns_503_and_logs_warning(self, client, monkeypatch, caplog):
        import logging
        from pydantic import SecretStr
        from backend.app.config import settings
        from backend.app.tts import clear_tts_cache

        clear_tts_cache()
        monkeypatch.setattr(settings, "GNANI_API_KEY", SecretStr('  ""  '))
        mock_post = AsyncMock()

        with caplog.at_level(logging.WARNING, logger="backend.app.tts"):
            with patch("httpx.AsyncClient.post", mock_post):
                resp = client.post("/api/tts", json={"text": "नमस्ते", "language": "hinglish"})

        assert resp.status_code == 503
        assert "Skipping Gnani TTS: GNANI_API_KEY is empty" in caplog.text
        mock_post.assert_not_called()

    def test_tts_parses_sse_data_chunks(self, client, monkeypatch):
        import base64
        from pydantic import SecretStr
        from backend.app.config import settings
        from backend.app.tts import clear_tts_cache

        clear_tts_cache()
        monkeypatch.setattr(settings, "GNANI_API_KEY", SecretStr("fake-gnani-secret"))

        chunk1 = base64.b64encode(b"ID3").decode()
        chunk2 = base64.b64encode(b"-audio").decode()
        sse_body = (
            f"data: {json.dumps({'audio': chunk1})}\n\n"
            f"data: {json.dumps({'data': chunk2})}\n\n"
            "data: [DONE]\n\n"
        )
        mock_http_resp = MagicMock()
        mock_http_resp.status_code = 200
        mock_http_resp.headers = {"content-type": "text/event-stream; charset=utf-8"}
        mock_http_resp.text = sse_body
        mock_http_resp.raise_for_status = MagicMock()
        mock_post = AsyncMock(return_value=mock_http_resp)

        with patch("httpx.AsyncClient.post", mock_post):
            resp = client.post("/api/tts", json={"text": "नमस्ते", "language": "hinglish"})

        assert resp.status_code == 200
        assert resp.content == b"ID3-audio"


# ==================== Voice latency & fallback model ====================

def _make_wav_seconds(seconds: float) -> bytes:
    import wave
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(16000)
        wf.writeframes(b"\x00\x00" * int(16000 * seconds))
    return buf.getvalue()


class TestLatencyAndFallback:
    def test_command_rejects_audio_over_4_seconds(self, client):
        import shutil
        if not shutil.which("ffprobe"):
            pytest.skip("ffprobe not installed")
        long_cmd_wav = _make_wav_seconds(5.0)
        resp = client.post(
            "/api/command",
            files={"audio": ("cmd.wav", io.BytesIO(long_cmd_wav), "audio/wav")},
            data={"language": "hinglish", "context": "consent"},
        )
        assert resp.status_code == 413

    def test_command_small_output_limit_and_no_retry(self, client, monkeypatch):
        from pydantic import SecretStr
        from backend.app.config import settings
        monkeypatch.setattr(settings, "GEMINI_API_KEY", SecretStr("fake-test-key"))

        mock_client = MagicMock()
        mock_client.models.generate_content.side_effect = RuntimeError("boom")

        with patch("google.genai.Client", return_value=mock_client):
            wav_data = _make_valid_wav()
            resp = client.post(
                "/api/command",
                files={"audio": ("cmd.wav", io.BytesIO(wav_data), "audio/wav")},
                data={"language": "hinglish", "context": "consent"},
            )
        assert resp.status_code == 502
        # No retry on /api/command
        assert mock_client.models.generate_content.call_count == 1
        call_cfg = mock_client.models.generate_content.call_args.kwargs["config"]
        assert call_cfg.max_output_tokens == 50
        assert getattr(call_cfg, "thinking_config", None) is None

    def test_extract_no_thinking_config_by_default(self, client, monkeypatch):
        from pydantic import SecretStr
        from backend.app.config import settings
        monkeypatch.setattr(settings, "GEMINI_API_KEY", SecretStr("fake-test-key"))
        monkeypatch.setattr(settings, "GEMINI_THINKING", "")

        ok_resp = MagicMock()
        ok_resp.text = json.dumps({"language_mix": "hinglish", "records": []})
        mock_client = MagicMock()
        mock_client.models.generate_content.return_value = ok_resp

        with patch("google.genai.Client", return_value=mock_client):
            wav_data = _make_valid_wav()
            resp = client.post(
                "/api/extract",
                files={"audio": ("note.wav", io.BytesIO(wav_data), "audio/wav")},
                data={"language": "hinglish"},
            )
        assert resp.status_code == 200
        call_cfg = mock_client.models.generate_content.call_args.kwargs["config"]
        assert call_cfg.max_output_tokens == 600
        assert getattr(call_cfg, "thinking_config", None) is None

    def test_command_400_config_field_retries_without_optional_fields(self, client, monkeypatch, caplog):
        from pydantic import SecretStr
        from backend.app.config import settings
        monkeypatch.setattr(settings, "GEMINI_API_KEY", SecretStr("fake-test-key"))

        ok_resp = MagicMock()
        ok_resp.text = json.dumps({"intent": "yes"})
        mock_client = MagicMock()
        mock_client.models.generate_content.side_effect = [
            RuntimeError("400 INVALID_ARGUMENT: unknown field max_output_tokens"),
            ok_resp,
        ]

        with patch("google.genai.Client", return_value=mock_client):
            with caplog.at_level("WARNING"):
                wav_data = _make_valid_wav()
                resp = client.post(
                    "/api/command",
                    files={"audio": ("cmd.wav", io.BytesIO(wav_data), "audio/wav")},
                    data={"language": "hinglish", "context": "consent"},
                )
        assert resp.status_code == 200
        assert resp.json()["intent"] == "yes"
        assert mock_client.models.generate_content.call_count == 2
        assert "max_output_tokens" in caplog.text
        second_cfg = mock_client.models.generate_content.call_args_list[1].kwargs["config"]
        assert getattr(second_cfg, "max_output_tokens", None) is None

    def test_extract_uses_fallback_model_on_503(self, client, monkeypatch):
        from pydantic import SecretStr
        from backend.app.config import settings
        monkeypatch.setattr(settings, "GEMINI_API_KEY", SecretStr("fake-test-key"))
        monkeypatch.setattr(settings, "GEMINI_FALLBACK_MODEL", "gemini-2.0-flash-lite")

        ok_resp = MagicMock()
        ok_resp.text = json.dumps({
            "language_mix": "hinglish",
            "records": [{
                "beneficiary_name": "Pooja",
                "category": "pregnant_woman",
                "pregnancy_month": 9,
                "age_months": None,
                "weight_kg": 58.0,
                "height_cm": None,
                "bp_status": None,
                "symptoms": [],
                "supplements": [],
                "referral": {"referred": False, "to": None},
                "next_visit_date": "2026-12-20",
                "uncertain_fields": [],
                "readback_text": ""
            }]
        })

        def _gen(**kwargs):
            if kwargs["model"] == settings.GEMINI_MODEL:
                raise RuntimeError("503 UNAVAILABLE")
            return ok_resp

        mock_client = MagicMock()
        mock_client.models.generate_content.side_effect = _gen

        with patch("google.genai.Client", return_value=mock_client):
            wav_data = _make_valid_wav()
            resp = client.post(
                "/api/extract",
                files={"audio": ("note.wav", io.BytesIO(wav_data), "audio/wav")},
                data={"language": "hinglish", "today": date.today().isoformat()},
            )
        assert resp.status_code == 200
        assert resp.json()["records"][0]["beneficiary_name"] == "Pooja"

    def test_extract_returns_503_when_model_unavailable(self, client, monkeypatch):
        from pydantic import SecretStr
        from backend.app.config import settings
        monkeypatch.setattr(settings, "GEMINI_API_KEY", SecretStr("fake-test-key"))
        monkeypatch.setattr(settings, "GEMINI_FALLBACK_MODEL", "")

        mock_client = MagicMock()
        mock_client.models.generate_content.side_effect = RuntimeError("503 UNAVAILABLE")

        with patch("google.genai.Client", return_value=mock_client):
            wav_data = _make_valid_wav()
            resp = client.post(
                "/api/extract",
                files={"audio": ("note.wav", io.BytesIO(wav_data), "audio/wav")},
                data={"language": "hinglish"},
            )
        assert resp.status_code == 503

    def test_extract_expected_field_returns_only_single_field(self, client, monkeypatch):
        from pydantic import SecretStr
        from backend.app.config import settings
        monkeypatch.setattr(settings, "GEMINI_API_KEY", SecretStr("fake-test-key"))
        monkeypatch.setattr(settings, "GEMINI_THINKING", "")

        ok_resp = MagicMock()
        ok_resp.text = json.dumps({"weight_kg": 64.0})
        mock_client = MagicMock()
        mock_client.models.generate_content.return_value = ok_resp

        with patch("google.genai.Client", return_value=mock_client):
            wav_data = _make_valid_wav()
            resp = client.post(
                "/api/extract",
                files={"audio": ("ans.wav", io.BytesIO(wav_data), "audio/wav")},
                data={
                    "language": "hinglish",
                    "expected_field": "weight_kg",
                    "beneficiary_name": "Meena Kumari",
                },
            )
        assert resp.status_code == 200
        assert resp.json() == {"field": "weight_kg", "value": 64.0}
        call_cfg = mock_client.models.generate_content.call_args.kwargs["config"]
        assert getattr(call_cfg, "thinking_config", None) is None
        assert "Meena Kumari" in call_cfg.system_instruction
        assert "Ignore names" in call_cfg.system_instruction

    def test_extract_expected_field_handles_unparseable_output_safely(self, client, monkeypatch):
        from pydantic import SecretStr
        from backend.app.config import settings
        monkeypatch.setattr(settings, "GEMINI_API_KEY", SecretStr("fake-test-key"))

        bad_resp = MagicMock()
        bad_resp.text = json.dumps({"weight_kg": "unclear"})
        mock_client = MagicMock()
        mock_client.models.generate_content.return_value = bad_resp

        with patch("google.genai.Client", return_value=mock_client):
            wav_data = _make_valid_wav()
            resp = client.post(
                "/api/extract",
                files={"audio": ("ans.wav", io.BytesIO(wav_data), "audio/wav")},
                data={"language": "hinglish", "expected_field": "weight_kg"},
            )
        assert resp.status_code == 200
        assert resp.json() == {"field": "weight_kg", "value": None}

    def test_extract_expected_field_passes_today_and_rejects_invalid_field(self, client, monkeypatch):
        from pydantic import SecretStr
        from backend.app.config import settings
        monkeypatch.setattr(settings, "GEMINI_API_KEY", SecretStr("fake-test-key"))

        today_str = date.today().isoformat()
        ok_resp = MagicMock()
        ok_resp.text = json.dumps({"next_visit_date": today_str})
        mock_client = MagicMock()
        mock_client.models.generate_content.return_value = ok_resp

        with patch("google.genai.Client", return_value=mock_client):
            wav_data = _make_valid_wav()
            resp = client.post(
                "/api/extract",
                files={"audio": ("ans.wav", io.BytesIO(wav_data), "audio/wav")},
                data={
                    "language": "hinglish",
                    "today": today_str,
                    "expected_field": "next_visit_date",
                },
            )
        assert resp.status_code == 200
        assert resp.json() == {"field": "next_visit_date", "value": today_str}
        call_kwargs = mock_client.models.generate_content.call_args.kwargs
        assert today_str in call_kwargs["config"].system_instruction
        assert today_str in call_kwargs["contents"][1]

        bad_field_resp = client.post(
            "/api/extract",
            files={"audio": ("ans.wav", io.BytesIO(wav_data), "audio/wav")},
            data={"language": "hinglish", "expected_field": "nonexistent_field"},
        )
        assert bad_field_resp.status_code == 422

    def test_extract_returns_detected_language_and_update_patch(self, client, monkeypatch):
        from pydantic import SecretStr
        from backend.app.config import settings
        monkeypatch.setattr(settings, "GEMINI_API_KEY", SecretStr("fake-test-key"))

        ok_resp = MagicMock()
        ok_resp.text = json.dumps({
            "language_mix": "benglish",
            "records": [{
                "beneficiary_name": None,
                "category": None,
                "pregnancy_month": None,
                "age_months": None,
                "weight_kg": None,
                "height_cm": None,
                "bp_status": None,
                "symptoms": ["fever"],
                "supplements": [],
                "referral": {"referred": False, "to": None},
                "next_visit_date": None,
                "uncertain_fields": [],
                "readback_text": "",
                "is_update": True,
                "target_hint": "review",
            }]
        })
        mock_client = MagicMock()
        mock_client.models.generate_content.return_value = ok_resp

        with patch("google.genai.Client", return_value=mock_client):
            wav_data = _make_valid_wav()
            resp = client.post(
                "/api/extract",
                files={"audio": ("upd.wav", io.BytesIO(wav_data), "audio/wav")},
                data={"language": "hinglish"},
            )
        assert resp.status_code == 200
        data = resp.json()
        assert data["detected_language"] == "benglish"
        assert data["records"][0]["is_update"] is True
        assert data["records"][0]["target_hint"] == "review"
        # Update patches must not generate missing-field follow-up questions
        assert data["missing"] == []
        assert data["followup"] is None

    def test_system_prompt_includes_benglish_glossary(self):
        from backend.app.extraction import SYSTEM_PROMPT
        for term in ("gorbhoboti", "shishu", "bori", "ojon", "bochhor", "chhoy", "bish", "trish"):
            assert term in SYSTEM_PROMPT

    def test_extract_expected_field_beneficiary_name(self, client, monkeypatch):
        from pydantic import SecretStr
        from backend.app.config import settings
        monkeypatch.setattr(settings, "GEMINI_API_KEY", SecretStr("fake-test-key"))

        ok_resp = MagicMock()
        ok_resp.text = json.dumps({"beneficiary_name": "Sunita Devi"})
        mock_client = MagicMock()
        mock_client.models.generate_content.return_value = ok_resp

        with patch("google.genai.Client", return_value=mock_client):
            wav_data = _make_valid_wav()
            resp = client.post(
                "/api/extract",
                files={"audio": ("name.wav", io.BytesIO(wav_data), "audio/wav")},
                data={
                    "language": "hinglish",
                    "expected_field": "beneficiary_name",
                },
            )
        assert resp.status_code == 200
        assert resp.json() == {"field": "beneficiary_name", "value": "Sunita Devi"}
        call_kwargs = mock_client.models.generate_content.call_args.kwargs
        assert "Ignore names" not in call_kwargs["config"].system_instruction
        assert "beneficiary_name" in call_kwargs["config"].system_instruction

    def test_extract_update_corrected_name_schema(self, client, monkeypatch):
        from pydantic import SecretStr
        from backend.app.config import settings
        monkeypatch.setattr(settings, "GEMINI_API_KEY", SecretStr("fake-test-key"))

        ok_resp = MagicMock()
        ok_resp.text = json.dumps({
            "language_mix": "hinglish",
            "records": [{
                "beneficiary_name": "Meenu",
                "corrected_name": "Meena",
                "category": None,
                "pregnancy_month": None,
                "age_months": None,
                "weight_kg": None,
                "height_cm": None,
                "bp_status": None,
                "symptoms": [],
                "supplements": [],
                "referral": {"referred": False, "to": None},
                "next_visit_date": None,
                "uncertain_fields": [],
                "readback_text": "",
                "is_update": True,
                "target_hint": "Meenu",
            }]
        })
        mock_client = MagicMock()
        mock_client.models.generate_content.return_value = ok_resp

        with patch("google.genai.Client", return_value=mock_client):
            wav_data = _make_valid_wav()
            resp = client.post(
                "/api/extract",
                files={"audio": ("rename.wav", io.BytesIO(wav_data), "audio/wav")},
                data={"language": "hinglish"},
            )
        assert resp.status_code == 200
        rec = resp.json()["records"][0]
        assert rec["is_update"] is True
        assert rec["beneficiary_name"] == "Meenu"
        assert rec["corrected_name"] == "Meena"

    def test_tts_env_aliases_and_outbound_logging(self, client, monkeypatch, caplog):
        import logging
        from pydantic import SecretStr
        from backend.app.config import _first_env, settings
        from backend.app.tts import clear_tts_cache

        monkeypatch.delenv("GNANI_API_KEY", raising=False)
        monkeypatch.setenv("TTS_API_KEY", "alias-key")
        monkeypatch.delenv("GNANI_TTS_URL", raising=False)
        monkeypatch.setenv("TTS_URL", "https://tts.example.com/v1/tts")
        assert _first_env("GNANI_API_KEY", "GNANI_TTS_API_KEY", "TTS_API_KEY") == "alias-key"
        assert _first_env("GNANI_TTS_URL", "TTS_URL") == "https://tts.example.com/v1/tts"

        clear_tts_cache()
        monkeypatch.setattr(settings, "GNANI_API_KEY", SecretStr("alias-key"))
        monkeypatch.setattr(settings, "GNANI_TTS_URL", "https://tts.example.com/v1/tts")

        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.headers = {"content-type": "audio/mpeg"}
        mock_resp.content = b"ID3-mock-mp3"
        mock_resp.raise_for_status = MagicMock()

        async def mock_post(*args, **kwargs):
            return mock_resp

        with caplog.at_level(logging.INFO, logger="backend.app.tts"):
            with patch("httpx.AsyncClient.post", side_effect=mock_post):
                resp = client.post("/api/tts", json={"text": "ঠিক আছে?", "language": "benglish"})
        assert resp.status_code == 200
        assert "Calling Gnani TTS url=https://tts.example.com/v1/tts lang=bn-IN" in caplog.text
