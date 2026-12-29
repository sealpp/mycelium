$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$latestExe = Join-Path $root "artifacts\latest\Mycelium.exe"

if (-not (Test-Path -LiteralPath $latestExe)) {
  throw "Latest desktop build is missing. Run npm run desktop:build-latest first."
}

Start-Process -FilePath $latestExe | Out-Null
Write-Output "Started: $latestExe"
