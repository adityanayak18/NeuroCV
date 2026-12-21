<#
.SYNOPSIS
  Puts the online edition of NeuroCV on the internet: database rules to Firebase, the website to Cloudflare Pages.
  First time? Follow docs/GO_LIVE.md; it needs your own (free) accounts.
.EXAMPLE
  .\scripts\deploy-online.ps1 -Check     Build and test everything, upload nothing.
.EXAMPLE
  .\scripts\deploy-online.ps1            Build, test, then ask before uploading.
#>
[CmdletBinding()]
param(
  [switch]$Check,
  [switch]$SkipTests,
  [string]$Project = 'neurocv'  # name of the Cloudflare Pages project
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$frontend = Join-Path $root 'frontend'
$hosting = Join-Path $root 'hosting'
$settings = Join-Path $frontend '.env.online.local'
$env:WRANGLER_SEND_METRICS = 'false'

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
Step 'Build the website' $frontend { npm run build:online }
if ($Check) { Write-Host "`nEverything is ready. Nothing was uploaded." -ForegroundColor Green; exit 0 }

Write-Host "`nThis publishes the database rules to Firebase project '$firebaseProject' and the website to Cloudflare Pages project '$Project'." -ForegroundColor Yellow
if ((Read-Host "Type yes to publish") -ne 'yes') { Write-Host 'Nothing was published.'; exit 0 }
Step 'Publish the database rules' $hosting { npx firebase deploy --only firestore --project $firebaseProject }
Step 'Publish the website' $hosting { npx wrangler pages deploy (Join-Path $frontend 'dist-online') --project-name $Project --branch main --commit-dirty=true }
Write-Host "`nPublished." -ForegroundColor Green
