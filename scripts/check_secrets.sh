#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
echo "=== Secret Scan ==="
FAIL=0

# Check for API key patterns in source files
if grep -rn --include="*.py" --include="*.ts" --include="*.tsx" --include="*.js" --include="*.json" --include="*.yml" --include="*.yaml" --include="*.env" -E 'AIza[A-Za-z0-9_-]{35}' . 2>/dev/null | grep -v node_modules | grep -v '.git/'; then
  echo "FAIL: Found AIza pattern"
  FAIL=1
fi

if grep -rn --include="*.py" --include="*.ts" --include="*.tsx" --include="*.js" --include="*.json" --include="*.yml" --include="*.yaml" --include="*.env" -E 'sk-[A-Za-z0-9]{20,}' . 2>/dev/null | grep -v node_modules | grep -v '.git/'; then
  echo "FAIL: Found sk- pattern"
  FAIL=1
fi

if grep -rn --include="*.py" --include="*.ts" --include="*.tsx" --include="*.js" --include="*.json" --include="*.yml" --include="*.yaml" --include="*.env" -E '-----BEGIN' . 2>/dev/null | grep -v node_modules | grep -v '.git/'; then
  echo "FAIL: Found private key"
  FAIL=1
fi

# Check for non-empty GEMINI_API_KEY= in committed files (skip .env.example which should be empty)
if grep -rn --include="*.env" -E 'GEMINI_API_KEY=.+' . 2>/dev/null | grep -v '.env.example' | grep -v node_modules | grep -v '.git/'; then
  echo "FAIL: Non-empty GEMINI_API_KEY found"
  FAIL=1
fi

if [ $FAIL -eq 1 ]; then
  echo "SECRET SCAN FAILED"
  exit 1
fi

echo "Secret scan passed."
