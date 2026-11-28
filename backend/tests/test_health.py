"""Smoke test for health endpoint."""

import pytest
from fastapi.testclient import TestClient

from backend.app.main import app


@pytest.fixture
def client():
    return TestClient(app)


def test_health_returns_ok(client):
    resp = client.get("/api/health")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "ok"
    assert "llm_configured" in data
    assert "mode" in data


def test_health_no_secrets(client):
    resp = client.get("/api/health")
    body = resp.text
    # Must never contain key patterns
    assert "AIza" not in body
    assert "sk-" not in body
    assert "BEGIN" not in body
