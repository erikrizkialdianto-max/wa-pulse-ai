# WA-Pulse - autostart pasca-reboot (Fase 5).
# Urutan: PostgreSQL (WSL) -> Redis (WSL, bila dipakai) -> server WA-Pulse (3000)
#         -> scheduler daemon. Idempoten: yang sudah jalan dilewati.
# Pendaftaran otomatis: lihat docs/runbook-operasional.md (Scheduled Task at logon).
$ErrorActionPreference = 'Continue'
$Root = 'C:\Users\EliteBook\wa-pulse-ai'
Set-Location $Root

function Test-Port([int]$Port) {
    return [bool](Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
}

Write-Output "[autostart] PostgreSQL (WSL)..."
wsl -d Ubuntu-24.04 -u root --exec bash -lc 'pg_ctlcluster 16 main start 2>/dev/null; pg_lsclusters | head -2'

Write-Output "[autostart] Redis (WSL)..."
wsl -d Ubuntu-24.04 -u root --exec bash -lc 'redis-cli -p 6379 ping 2>/dev/null || (redis-server --daemonize yes --port 6379 --bind 127.0.0.1); redis-cli -p 6379 ping'

if (Test-Port 3000) {
    Write-Output "[autostart] WA-Pulse sudah jalan di port 3000 - dilewati."
} else {
    Write-Output "[autostart] Menyalakan WA-Pulse (port 3000)..."
    Start-Process -FilePath 'node' -ArgumentList 'node_modules/next/dist/bin/next','start','-p','3000' `
        -WorkingDirectory $Root `
        -RedirectStandardOutput "$env:TEMP\wapulse-out.log" `
        -RedirectStandardError "$env:TEMP\wapulse-err.log" -WindowStyle Hidden
    Start-Sleep -Seconds 10
}

$scheduler = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -match 'scheduler\.ts' }
if ($scheduler) {
    Write-Output "[autostart] Scheduler sudah jalan - dilewati."
} else {
    Write-Output "[autostart] Menyalakan scheduler daemon..."
    New-Item -ItemType Directory -Force -Path "$Root\storage\logs" | Out-Null
    Start-Process -FilePath 'npx.cmd' -ArgumentList 'tsx','scripts/scheduler.ts' `
        -WorkingDirectory $Root `
        -RedirectStandardOutput "$Root\storage\logs\scheduler.out.log" `
        -RedirectStandardError "$Root\storage\logs\scheduler.err.log" -WindowStyle Hidden
    Start-Sleep -Seconds 5
}

try {
    $health = Invoke-RestMethod -Uri 'http://127.0.0.1:3000/api/health' -TimeoutSec 20
    Write-Output "[autostart] SEHAT: status=$($health.status) commit=$($health.commit) db=$($health.checks.database)"
} catch {
    Write-Output "[autostart] PERINGATAN: health check gagal - lihat %TEMP%\wapulse-err.log"
}

