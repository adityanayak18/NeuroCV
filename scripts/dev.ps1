<#
.SYNOPSIS
  Development mode: API with auto-reload on :8000 and the Vite dev server on :5173 (hot reload).
  Opens each in its own PowerShell window. Close the windows to stop.
#>
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$backend = Join-Path $root 'backend'
$frontend = Join-Path $root 'frontend'
$venvPy = Join-Path $backend '.venv\Scripts\python.exe'
if (-not (Test-Path $venvPy)) { throw 'Run .\scripts\setup.ps1 first.' }

Start-Process powershell -WorkingDirectory $backend -ArgumentList '-NoExit', '-Command',
  "& '$venvPy' -m uvicorn neurocv.main:app --host 127.0.0.1 --port 8000 --reload"
Start-Process powershell -WorkingDirectory $frontend -ArgumentList '-NoExit', '-Command', 'npm run dev'
Write-Host 'API: http://127.0.0.1:8000/api/v1/health   Web (hot reload): http://127.0.0.1:5173/' -ForegroundColor Green
