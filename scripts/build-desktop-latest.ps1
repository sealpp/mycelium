param(
  [switch]$Run
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$sourceExe = Join-Path $root "src-tauri\target\release\mycelium.exe"
$latestDir = Join-Path $root "artifacts\latest"
$latestExe = Join-Path $latestDir "Mycelium.exe"
$tempExe = Join-Path $latestDir "Mycelium.exe.next"
$cargoBin = Join-Path $env:USERPROFILE ".cargo\bin"

Push-Location $root
try {
  if (Test-Path -LiteralPath $cargoBin) {
    $env:Path = $cargoBin + ";" + $env:Path
  }

  $running = Get-Process -Name "mycelium" -ErrorAction SilentlyContinue
  if ($running) {
    $running | Stop-Process -Force
    Start-Sleep -Milliseconds 300
  }

  npm run build
  npx tauri build --no-bundle

  if (-not (Test-Path -LiteralPath $sourceExe)) {
    throw "Desktop executable was not produced at $sourceExe"
  }

  New-Item -ItemType Directory -Force -Path $latestDir | Out-Null
  Remove-Item -LiteralPath $tempExe -Force -ErrorAction SilentlyContinue
  Copy-Item -LiteralPath $sourceExe -Destination $tempExe -Force
  Move-Item -LiteralPath $tempExe -Destination $latestExe -Force

  Write-Output "Latest desktop build: $latestExe"
  if ($Run) {
    Start-Process -FilePath $latestExe | Out-Null
    Write-Output "Started: $latestExe"
  }
}
finally {
  Pop-Location
}
