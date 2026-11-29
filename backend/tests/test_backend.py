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

    def test_command_returns_503_without_key(self, client):
        wav_data = _make_valid_wav()
        resp = client.post(
            "/api/command",
            files={"audio": ("test.wav", io.BytesIO(wav_data), "audio/wav")},
            data={"language": "hinglish", "context": "consent"},
        )
        assert resp.status_code == 503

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
