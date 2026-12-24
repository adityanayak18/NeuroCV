<#
.SYNOPSIS
  Tests the online edition of NeuroCV and publishes its database rules to Firebase.
  The website itself is built and published by Cloudflare Pages from GitHub on every push to master.
  First time? Follow docs/GO_LIVE.md; it needs your own (free) accounts.
.EXAMPLE
  .\scripts\deploy-online.ps1 -Check     Test everything and build the website once, upload nothing.
.EXAMPLE
  .\scripts\deploy-online.ps1            Test, then ask before publishing the database rules.
#>
[CmdletBinding()]
param(
  [switch]$Check,
  [switch]$SkipTests
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$frontend = Join-Path $root 'frontend'
$hosting = Join-Path $root 'hosting'
$settings = Join-Path $frontend '.env.online.local'

function Step($name, $dir, [scriptblock]$cmd) {
  Write-Host "`n==> $name" -ForegroundColor Cyan
  $ErrorActionPreference = 'Continue'  # tools print notes to the error stream; the exit code below decides
  Push-Location $dir
  try { & $cmd; if ($LASTEXITCODE -ne 0) { throw "$name failed. Nothing after this step was done." } } finally { Pop-Location }
}

if (-not (Test-Path (Join-Path $hosting 'node_modules'))) { Step 'Install the hosting tools (once)' $hosting { npm ci --no-audit --no-fund } }
if (-not $SkipTests) {
  Step 'Database rules: try to break in' $hosting { npm run test:rules }
  Step 'Online edition in a real browser, with test accounts' $frontend { npm run e2e:online }
}
if (-not (Test-Path $settings)) {
  if ($Check) { Write-Host "`nReady, except for your account settings: $settings (docs/GO_LIVE.md, part 1)." -ForegroundColor Yellow; exit 0 }
  throw "Missing $settings. See docs/GO_LIVE.md, part 1."
}
$firebaseProject = (Get-Content $settings | Where-Object { $_ -match '^VITE_FIREBASE_PROJECT_ID=(.+)$' } | ForEach-Object { $Matches[1].Trim() })
if ($Check) {
  Step 'Build the website, as Cloudflare will' $frontend { npm run build:online }
  Write-Host "`nEverything is ready. Nothing was uploaded." -ForegroundColor Green
  exit 0
}

Write-Host "`nThis publishes the database rules (hosting/firestore.rules) to Firebase project '$firebaseProject'." -ForegroundColor Yellow
if ((Read-Host "Type yes to publish") -ne 'yes') { Write-Host 'Nothing was published.'; exit 0 }
Step 'Publish the database rules' $hosting { npx firebase deploy --only firestore --project $firebaseProject }
Write-Host "`nDatabase rules published. The website publishes itself when you push to master on GitHub." -ForegroundColor Green
