# WA-Pulse — uji restore backup ke database SEMENTARA (Fase 5).
# Aman: hanya membuat database wapulse_restore_test, memulihkan file backup
# pilihan ke sana, memverifikasi tabelnya, lalu MENGHAPUS database sementara.
# Database utama TIDAK disentuh. Restore sungguhan ke utama adalah keputusan
# operasional terpisah (lihat runbook + persetujuan pemilik).
param(
    [Parameter(Mandatory = $true)][string]$File
)
$ErrorActionPreference = 'Stop'

if (-not (Test-Path $File)) { throw "File backup tidak ditemukan: $File" }
$wslFile = $File.Replace('C:', '/mnt/c').Replace('\', '/')

Write-Output "Membuat database uji wapulse_restore_test..."
wsl -d Ubuntu-24.04 -u root --exec bash -lc 'PGPASSWORD=wapulse_dev dropdb -h 127.0.0.1 -U wapulse --if-exists wapulse_restore_test; PGPASSWORD=wapulse_dev createdb -h 127.0.0.1 -U wapulse wapulse_restore_test'

Write-Output "Memulihkan $File ke database uji..."
wsl -d Ubuntu-24.04 -u root --exec bash -lc "PGPASSWORD=wapulse_dev psql -h 127.0.0.1 -U wapulse -d wapulse_restore_test -q -v ON_ERROR_STOP=1 -f $wslFile"

# Verifikasi lewat file SQL sementara (menghindari quoting berlapis).
$checkSql = Join-Path $env:TEMP 'wapulse-restore-check.sql'
@'
SELECT 'tables=' || count(*) FROM information_schema.tables WHERE table_schema = 'public';
SELECT 'Session=' || (to_regclass('public."Session"') IS NOT NULL);
SELECT 'GroupConfig=' || (to_regclass('public."GroupConfig"') IS NOT NULL);
SELECT 'MessageLog=' || (to_regclass('public."MessageLog"') IS NOT NULL);
SELECT 'SummaryReport=' || (to_regclass('public."SummaryReport"') IS NOT NULL);
SELECT 'KpiSyncRecord=' || (to_regclass('public."KpiSyncRecord"') IS NOT NULL);
'@ | Set-Content -Path $checkSql -Encoding ascii
$checkWsl = $checkSql.Replace('C:', '/mnt/c').Replace('\', '/')

$results = wsl -d Ubuntu-24.04 -u root --exec bash -lc "PGPASSWORD=wapulse_dev psql -h 127.0.0.1 -U wapulse -d wapulse_restore_test -t -A -f $checkWsl"
Write-Output ($results -join "`n")

foreach ($line in $results) {
    if ($line -match '^tables=(\d+)$' -and [int]$Matches[1] -lt 5) { throw "Jumlah tabel hasil restore kurang dari 5: $line" }
    if ($line -match '^(.+)=False$') { throw "Tabel wajib hilang setelah restore: $($Matches[1])" }
}
Write-Output "RESTORE OK: semua tabel wajib ada."

wsl -d Ubuntu-24.04 -u root --exec bash -lc 'PGPASSWORD=wapulse_dev dropdb -h 127.0.0.1 -U wapulse wapulse_restore_test'
Remove-Item $checkSql -Force -ErrorAction SilentlyContinue
Write-Output "Database uji dihapus. Database utama tidak disentuh."
