<#
.SYNOPSIS
  Runs every automated check: backend tests + lint, frontend types + lint + unit tests + build,
  and the Playwright end-to-end journey (uses installed Microsoft Edge; no browser download).
#>
[CmdletBinding()]
param([switch]$SkipE2E)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$venvPy = Join-Path $root 'backend\.venv\Scripts\python.exe'
$failed = @()
function Run($name, $dir, [scriptblock]$cmd) {
  Write-Host "`n==> $name" -ForegroundColor Cyan
  Push-Location $dir
  try { & $cmd; if ($LASTEXITCODE -ne 0) { $script:failed += $name } } finally { Pop-Location }
}
Run 'Backend tests (pytest)' (Join-Path $root 'backend') { & $venvPy -m pytest -q }
Run 'Backend lint (ruff)' (Join-Path $root 'backend') { & $venvPy -m ruff check . }
Run 'Frontend lint (eslint)' (Join-Path $root 'frontend') { npx eslint . }
Run 'Frontend unit tests (vitest)' (Join-Path $root 'frontend') { npx vitest run }
Run 'Frontend type-check + build' (Join-Path $root 'frontend') { npm run build }
Run 'Browser-only version build' (Join-Path $root 'frontend') { npx vite build --mode browser }
if (-not $SkipE2E) {
  if (-not (Test-Path (Join-Path $root 'hosting\node_modules'))) { Run 'Install the hosting tools (once)' (Join-Path $root 'hosting') { npm ci --no-audit --no-fund } }
  Run 'End-to-end journey (Playwright, Edge)' (Join-Path $root 'frontend') { npx playwright test }
  Run 'Browser-only version (Playwright, Edge)' (Join-Path $root 'frontend') { npm run e2e:browser }
  Run 'Database rules (Firebase test tools)' (Join-Path $root 'hosting') { npm run test:rules }
  Run 'Online edition (Playwright, Edge, test accounts)' (Join-Path $root 'frontend') { npm run e2e:online }
}
if ($failed.Count) { Write-Host "`nFAILED: $($failed -join ', ')" -ForegroundColor Red; exit 1 }
Write-Host "`nAll checks passed." -ForegroundColor Green
