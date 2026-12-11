<#
  Runs the standing browser suite headless in the official Playwright image against a throwaway Vite dev server (port 5235, own
  process, stopped at the end). Every backend request is answered by the tests themselves; nothing reaches a dev backend.
  Usage: .\frontend\e2e\run-e2e.ps1 [-Grep <pattern>]
#>
param([string]$Grep = '')
$ErrorActionPreference = 'Stop'
$frontend = Split-Path -Parent $PSScriptRoot
$version = (Get-Content (Join-Path $PSScriptRoot 'playwright-version.txt') -Raw).Trim()
$port = 5235
if (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) { throw "Port $port is busy" }
$vite = Start-Process -FilePath 'npx.cmd' -ArgumentList @('vite', '--host', '0.0.0.0', '--port', $port) -WorkingDirectory $frontend -WindowStyle Hidden -PassThru
try {
  $deadline = (Get-Date).AddSeconds(60)
  while (-not (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)) {
    if ((Get-Date) -gt $deadline) { throw 'Vite did not start' }
    Start-Sleep -Milliseconds 500
  }
  $inner = "mkdir -p /pw && cp -r /src/e2e /pw/e2e && cp /src/tsconfig.e2e.json /pw/tsconfig.json 2>/dev/null; cd /pw && npm init -y >/dev/null && npm i --no-audit --no-fund @playwright/test@$version >/dev/null && npx playwright test -c e2e/playwright.config.ts $(if ($Grep) { "-g '$Grep'" })"
  docker run --rm --ipc=host --add-host=host.docker.internal:host-gateway -v "${frontend}:/src:ro" -e PV_E2E_BASE="http://host.docker.internal:$port" "mcr.microsoft.com/playwright:v$version-noble" bash -c $inner
} finally {
  Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match "vite.*--port $port" } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Stop-Process -Id $vite.Id -Force -ErrorAction SilentlyContinue
}
