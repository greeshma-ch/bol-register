# Bol Register Verification Script (PowerShell)
$ErrorActionPreference = "Stop"
Set-Location (Split-Path $PSScriptRoot)
Write-Host "=== Bol Register Verification ===" -ForegroundColor Cyan

Write-Host "[1/5] Backend tests..." -ForegroundColor Yellow
python -m pytest backend/tests/ -v --tb=short
if ($LASTEXITCODE -ne 0) { Write-Host "FAIL: backend tests" -ForegroundColor Red; exit 1 }

Write-Host "[2/5] Frontend tests..." -ForegroundColor Yellow
Push-Location frontend
npm test
if ($LASTEXITCODE -ne 0) { Pop-Location; Write-Host "FAIL: frontend tests" -ForegroundColor Red; exit 1 }
Pop-Location

Write-Host "[3/5] Secret scan..." -ForegroundColor Yellow
& "$PSScriptRoot\check_secrets.ps1"
if ($LASTEXITCODE -ne 0) { Write-Host "FAIL: secrets found" -ForegroundColor Red; exit 1 }

Write-Host "[4/5] Docker build & health check..." -ForegroundColor Yellow
docker compose build --quiet
if ($LASTEXITCODE -ne 0) { Write-Host "FAIL: docker compose build" -ForegroundColor Red; exit 1 }
docker compose up -d
if ($LASTEXITCODE -ne 0) { Write-Host "FAIL: docker compose up" -ForegroundColor Red; exit 1 }
Write-Host "Waiting for health check..."
$healthy = $false
for ($i = 0; $i -lt 30; $i++) {
    try {
        $resp = Invoke-RestMethod -Uri "http://localhost:3000/api/health" -TimeoutSec 3 -ErrorAction Stop
        if ($resp.status -eq "ok") { $healthy = $true; break }
    } catch {}
    Start-Sleep -Seconds 2
}
if (-not $healthy) { Write-Host "FAIL: health check timeout" -ForegroundColor Red; docker compose down; exit 1 }

$health = Invoke-RestMethod -Uri "http://localhost:3000/api/health"
Write-Host "Health: $($health | ConvertTo-Json -Compress)"
if ($health.llm_configured -ne $false) {
    Write-Host "FAIL: expected llm_configured false" -ForegroundColor Red
    docker compose down; exit 1
}

Write-Host "[5/5] Checking for key patterns in running app and built bundle..." -ForegroundColor Yellow
$index = Invoke-WebRequest -Uri "http://localhost:3000/" -UseBasicParsing
if ($index.Content -notmatch '<div id="root">') {
    Write-Host "FAIL: index.html missing root" -ForegroundColor Red; docker compose down; exit 1
}
if ($index.Content -match 'AIza|sk-|BEGIN PRIVATE') {
    Write-Host "FAIL: secrets in frontend" -ForegroundColor Red; docker compose down; exit 1
}
$bundleSecrets = docker compose exec -T app grep -rnE 'AIza[A-Za-z0-9_-]{35}|sk-[A-Za-z0-9]{20,}|-----BEGIN' /app/static/ 2>$null
if ($LASTEXITCODE -eq 0 -and $bundleSecrets) {
    Write-Host "FAIL: secrets in built bundle" -ForegroundColor Red; docker compose down; exit 1
}

docker compose down
Write-Host "=== ALL CHECKS PASSED ===" -ForegroundColor Green
