<#
.SYNOPSIS
  Starts NeuroCV (one local process serving the API and the built web app) and opens it.
.EXAMPLE
  .\scripts\start.ps1            # http://127.0.0.1:8000
  .\scripts\start.ps1 -Port 8010 -NoBrowser
#>
[CmdletBinding()]
param([int]$Port = 0, [switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$backend = Join-Path $root 'backend'
$venvPy = Join-Path $backend '.venv\Scripts\python.exe'

if (-not (Test-Path $venvPy)) { throw 'Not set up yet. Run .\scripts\setup.ps1 first.' }
if (-not (Test-Path (Join-Path $root 'frontend\dist\index.html'))) {
  throw 'The web app is not built. Run .\scripts\setup.ps1 (or: cd frontend; npm run build).'
}
if ($Port -gt 0) { $env:NEUROCV_PORT = "$Port" }
$p = if ($env:NEUROCV_PORT) { $env:NEUROCV_PORT } else { '8000' }
if ($Port -gt 0) {
  # A custom port also needs to be an allowed browser origin.
  $env:NEUROCV_ALLOWED_ORIGINS = "[`"http://127.0.0.1:$p`",`"http://localhost:$p`"]"
}
$url = "http://127.0.0.1:$p/"

if (-not $NoBrowser) {
  # Open the browser once the server answers its health check.
  Start-Job -ScriptBlock {
    param($u)
    for ($i = 0; $i -lt 40; $i++) {
      try { Invoke-WebRequest -UseBasicParsing "$($u)api/v1/health" -TimeoutSec 1 | Out-Null; Start-Process $u; return } catch { Start-Sleep -Milliseconds 500 }
    }
  } -ArgumentList $url | Out-Null
}
Write-Host "NeuroCV running at $url  (Ctrl+C to stop). Data: $env:LOCALAPPDATA\NeuroCV" -ForegroundColor Green
Push-Location $backend
try { & $venvPy -m neurocv } finally { Pop-Location }
