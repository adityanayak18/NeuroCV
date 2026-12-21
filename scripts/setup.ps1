<#
.SYNOPSIS
  One-time setup for NeuroCV on Windows. Installs Python and Node dependencies locally,
  copies the on-device face model assets, and builds the web app.
.NOTES
  Needs internet once (pip, npm, and about 135 MB of models: face check, dictation and the interviewer's voice).
  Afterwards NeuroCV runs fully offline. Nothing is installed system-wide.
#>
[CmdletBinding()]
param(
  [switch]$SkipBuild,
  [switch]$SkipModel  # skip the face, dictation and voice downloads (camera check and dictation stay off; browser voice is used)
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$backend = Join-Path $root 'backend'
$frontend = Join-Path $root 'frontend'

function Step($msg) { Write-Host "`n==> $msg" -ForegroundColor Cyan }

Step 'Checking prerequisites'
$pyExe = $null; $pyArgs = @()
if (Get-Command py -ErrorAction SilentlyContinue) {
  foreach ($v in '3.12', '3.13', '3.11') {
    & py "-$v" -c "import sys" 2>$null
    if ($LASTEXITCODE -eq 0) { $pyExe = 'py'; $pyArgs = @("-$v"); break }
  }
}
if (-not $pyExe -and (Get-Command python -ErrorAction SilentlyContinue)) { $pyExe = 'python' }
if (-not $pyExe) { throw 'Python 3.11-3.13 is required. Install it from python.org, then rerun this script.' }
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Node.js 20+ is required. Install the LTS from nodejs.org, then rerun.' }
Write-Host ("Python: " + (& $pyExe @pyArgs --version)); Write-Host ("Node:   " + (node --version))

Step 'Creating Python virtual environment (backend\.venv)'
$venvPy = Join-Path $backend '.venv\Scripts\python.exe'
if (-not (Test-Path $venvPy)) { & $pyExe @pyArgs -m venv (Join-Path $backend '.venv') }
& $venvPy -m pip install --upgrade pip --quiet
& $venvPy -m pip install -r (Join-Path $backend 'requirements-dev.txt') --quiet
if ($LASTEXITCODE -ne 0) { throw 'pip install failed.' }

Step 'Preparing the interviewer voice (~100 MB, one time, runs on this PC)'
Push-Location $backend
try {
  if ($SkipModel) { & $venvPy -m neurocv.voice_setup --offline } else { & $venvPy -m neurocv.voice_setup }
  if ($LASTEXITCODE -ne 0) { Write-Warning 'The interviewer voice is not installed; the browser voice is used instead. Rerun this script to retry.' }
} finally { Pop-Location }

Step 'Installing web dependencies (frontend\node_modules)'
Push-Location $frontend
try {
  npm ci --no-audit --no-fund
  if ($LASTEXITCODE -ne 0) { throw 'npm ci failed. If the project is inside OneDrive, pause syncing and retry.' }

  Step 'Preparing on-device face analysis assets'
  if ($SkipModel) { node scripts/setup-assets.mjs --offline } else { node scripts/setup-assets.mjs }
  if ($LASTEXITCODE -ne 0) { Write-Warning 'Face assets are incomplete; everything except the optional camera check still works.' }

  if (-not $SkipBuild) {
    Step 'Building the web app (frontend\dist)'
    npm run build
    if ($LASTEXITCODE -ne 0) { throw 'Build failed.' }
  }
} finally { Pop-Location }

$envFile = Join-Path $backend '.env'
if (-not (Test-Path $envFile)) {
  Copy-Item (Join-Path $backend '.env.example') $envFile
  Write-Host "Created backend\.env from .env.example (local-only defaults)."
}

Write-Host "`nSetup complete. Start NeuroCV with:  .\scripts\start.ps1" -ForegroundColor Green
