# Secret Scan (PowerShell)
$ErrorActionPreference = "Stop"
Set-Location (Split-Path $PSScriptRoot)
Write-Host "=== Secret Scan ===" -ForegroundColor Cyan
$fail = $false

$extensions = @("*.py", "*.ts", "*.tsx", "*.js", "*.json", "*.yml", "*.yaml")
$excludeDirs = @("node_modules", ".git", ".venv", "__pycache__")

function Search-Pattern {
    param([string]$Pattern, [string]$Label)
    foreach ($ext in $extensions) {
        $files = Get-ChildItem -Path . -Filter $ext -Recurse -File -ErrorAction SilentlyContinue |
            Where-Object { $_.FullName -notmatch ($excludeDirs -join '|') }
        foreach ($f in $files) {
            $matches = Select-String -Path $f.FullName -Pattern $Pattern -ErrorAction SilentlyContinue
            if ($matches) {
                foreach ($m in $matches) {
                    Write-Host "FOUND $Label in $($m.Path):$($m.LineNumber)" -ForegroundColor Red
                }
                return $true
            }
        }
    }
    return $false
}

if (Search-Pattern 'AIza[A-Za-z0-9_\-]{35}' 'AIza key pattern') { $fail = $true }
if (Search-Pattern 'sk-[A-Za-z0-9]{20,}' 'sk- key pattern') { $fail = $true }
if (Search-Pattern '-----BEGIN' 'private key') { $fail = $true }

# Check for non-empty GEMINI_API_KEY= in .env files
$envFiles = Get-ChildItem -Path . -Filter "*.env" -Recurse -File -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -ne ".env.example" -and $_.FullName -notmatch ($excludeDirs -join '|') }
foreach ($f in $envFiles) {
    $matches = Select-String -Path $f.FullName -Pattern 'GEMINI_API_KEY=.+' -ErrorAction SilentlyContinue
    if ($matches) {
        Write-Host "FOUND non-empty GEMINI_API_KEY in $($f.FullName)" -ForegroundColor Red
        $fail = $true
    }
}

if ($fail) {
    Write-Host "SECRET SCAN FAILED" -ForegroundColor Red
    exit 1
}

Write-Host "Secret scan passed." -ForegroundColor Green
