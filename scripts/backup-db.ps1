# WA-Pulse — backup database terjadwal manual (Fase 5).
# Hasil: storage/backups/wapulse-YYYYMMDD-HHmm.sql ; hanya 7 backup terbaru disimpan.
# Registrasi terjadwal (harian): lihat docs/runbook-operasional.md.
$ErrorActionPreference = 'Stop'
$Root = 'C:\Users\EliteBook\wa-pulse-ai'
$BackupDir = Join-Path $Root 'storage\backups'
New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null

$stamp = Get-Date -Format 'yyyyMMdd-HHmm'
$target = Join-Path $BackupDir "wapulse-$stamp.sql"
$wslTarget = $target.Replace('C:', '/mnt/c').Replace('\', '/')

wsl -d Ubuntu-24.04 -u root --exec bash -lc "PGPASSWORD=wapulse_dev pg_dump -h 127.0.0.1 -U wapulse -d wapulse > $wslTarget"
if (-not (Test-Path $target) -or (Get-Item $target).Length -eq 0) {
    throw "Backup gagal atau kosong: $target"
}

Write-Output "Backup selesai: $target ($([math]::Round((Get-Item $target).Length / 1KB)) KB)"

$old = Get-ChildItem $BackupDir -Filter 'wapulse-*.sql' | Sort-Object LastWriteTime -Descending | Select-Object -Skip 7
foreach ($f in $old) {
    Remove-Item $f.FullName -Force
    Write-Output "Rotasi hapus lama: $($f.Name)"
}
