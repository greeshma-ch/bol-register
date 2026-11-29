#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
echo "=== Bol Register Verification ==="

echo "[1/5] Backend tests..."
python -m pytest backend/tests/ -v --tb=short || { echo "FAIL: backend tests"; exit 1; }

echo "[2/5] Frontend tests..."
cd frontend && npm test && cd ..

echo "[3/5] Secret scan..."
bash scripts/check_secrets.sh || { echo "FAIL: secrets found"; exit 1; }

echo "[4/5] Docker build & health check..."
docker compose build --quiet
docker compose up -d
echo "Waiting for health check..."
for i in $(seq 1 30); do
  if curl -sf http://localhost:3000/api/health > /dev/null 2>&1; then
    break
  fi
  sleep 2
done
HEALTH=$(curl -sf http://localhost:3000/api/health)
echo "Health: $HEALTH"
echo "$HEALTH" | grep -q '"llm_configured":false' || { echo "FAIL: expected llm_configured false"; docker compose down; exit 1; }

echo "[5/5] Checking for key patterns in running app and built bundle..."
INDEX=$(curl -sf http://localhost:3000/)
echo "$INDEX" | grep -q '<div id="root">' || { echo "FAIL: index.html missing root"; docker compose down; exit 1; }
echo "$INDEX" | grep -qiE 'AIza|sk-|BEGIN PRIVATE' && { echo "FAIL: secrets in frontend"; docker compose down; exit 1; }
if docker compose exec -T app grep -rnE 'AIza[A-Za-z0-9_-]{35}|sk-[A-Za-z0-9]{20,}|-----BEGIN' /app/static/ 2>/dev/null; then
  echo "FAIL: secrets in built bundle"
  docker compose down
  exit 1
fi

docker compose down
echo "=== ALL CHECKS PASSED ==="
