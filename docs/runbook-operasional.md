# Runbook Operasional WA-Pulse AI — server lokal (Fase 5)

Target: satu laptop ini. Tidak ada server publik untuk WA-Pulse; akses dari
mesin ini sendiri. CakraHR berjalan berdampingan dan punya runbook sendiri di
repo-nya (`deploy/` untuk kemasan Docker Azure VM bila suatu saat pindah).

## Peta layanan

| Komponen | Cara jalan | Port |
|---|---|---|
| PostgreSQL wapulse | WSL Ubuntu-24.04 cluster 16 (`pg_ctlcluster`) | 5432 (di WSL) |
| Redis | WSL `redis-server` daemonize | 6379 |
| WA-Pulse web + Baileys | `node node_modules/next/dist/bin/next start -p 3000` | 3000 |
| Scheduler daemon | `npx tsx scripts/scheduler.ts` (ticker HTTP ke server utama) | — |
| CakraHR | Terpisah: `php artisan serve` 8000 + tunnel ngrok + MySQL XAMPP | 8000 |

## Menyalakan semuanya (pasca-reboot)

```powershell
cd C:\Users\EliteBook\wa-pulse-ai
powershell -ExecutionPolicy Bypass -File scripts\start-all.ps1
```

Script itu idempoten: komponen yang sudah jalan dilewati. Diakhiri health
check dan mencetak status + commit hash. Tunggu sampai tertulis `SEHAT`.

### Autostart otomatis saat login Windows (satu kali, atas persetujuan pemilik)

```powershell
$action  = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument '-NoProfile -ExecutionPolicy Bypass -File C:\Users\EliteBook\wa-pulse-ai\scripts\start-all.ps1'
$trigger = New-ScheduledTaskTrigger -AtLogOn
Register-ScheduledTask -TaskName 'WAPulse-Autostart' -Action $action -Trigger $trigger -Force
```

### Backup database

Manual: `powershell -ExecutionPolicy Bypass -File scripts\backup-db.ps1`
(hasil di `storage/backups/`, simpan 7 terakhir). Jadwalkan harian via
Scheduled Task bila diinginkan pemilik (action yang sama ke script backup).

Uji restore (aman, ke database sementara lalu dihapus):

```powershell
powershell -ExecutionPolicy Bypass -File scripts\restore-db.ps1 -File storage\backups\wapulse-YYYYMMDD-HHMM.sql
```

Restore sungguhan ke database utama **tidak** dilakukan script ini — itu
keputusan operasional pemilik dengan konfirmasi terpisah.

## Smoke test / pasca-deploy

```powershell
curl.exe -s http://127.0.0.1:3000/api/health
# berharap: {"status":"ok","commit":"<hash main terbaru>","checks":{"database":true}}
git rev-parse HEAD   # harus sama dengan field commit di atas
```

## Rollback

1. Hentikan proses port 3000
2. `git checkout main && git pull`
3. `npm ci && npm run build` (atau checkout commit target bila rollback versi)
4. `powershell -File scripts\start-all.ps1`
5. Ulangi smoke test di atas

## Troubleshooting cepat

| Gejala | Penyebab umum | Cek |
|---|---|---|
| Dashboard 500 di semua API | PostgreSQL WSL mati | `pg_lsclusters` di WSL; jalankan start-all |
| Gerbang QR tidak muncul / loop reconnect | Sesi Baileys logout/rusak atau dua proses | Satu proses saja di port 3000; arsipkan `storage/baileys-auth/default` lalu restart & scan ulang |
| Rangkuman terjadwal tidak jalan | Scheduler mati atau CRON_SECRET beda | `storage/logs/scheduler.*.log`; secret sama di `.env` server |
| Semua API 401 | Sesi QR putus | Buka halaman Sessions / pindai QR di gerbang |

Log: server `%TEMP%\wapulse-out.log` / `wapulse-err.log`; scheduler
`storage/logs/scheduler.*.log`.
