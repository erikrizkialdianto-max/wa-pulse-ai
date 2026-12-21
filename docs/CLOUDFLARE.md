# Arsitektur Cloudflare (target deploy)

Alur end-to-end target production:

1. **Pesan masuk** — Bot Baileys di VPS (atau Fonnte cloud) meneruskan
   pesan grup per HTTP POST ke endpoint Worker
   `POST /api/webhooks/fonnte` (payload Fonnte: `device`, `sender`,
   `member`, `name`, `message`, `url`, `filename`, `extension`,
   `timestamp`, `inboxid`).
2. **Simpan media & log** — Worker mengunduh lampiran, mengunggahnya ke
   **Cloudflare R2** (binding `MEDIA_BUCKET` / kredensial S3-compatible),
   lalu menyimpan teks + URL media ke `message_logs` di PostgreSQL
   (Supabase pada target deploy; lokal: PostgreSQL via Prisma).
3. **Rangkuman terjadwal** — Cron Trigger Workers (`* * * * *` di
   `wrangler.jsonc`) memanggil logika yang sama dengan
   `POST /api/cron` (header `x-cron-secret`): grup yang jadwal cron-nya
   cocok (WIB) dirangkum lewat Gemini, hasil `SummaryReport` disimpan,
   lalu laporan dikirim balik via engine sesi (Fonnte API di
   `api.fonnte.com/send` atau bridge Baileys di VPS).
4. **Kontrol dashboard** — Next.js di Workers/Pages memantau sesi, QR
   (status + QRNow dari database; Supabase Realtime bila Supabase
   dikonfigurasi), mengubah prompt AI, dan tombol Summarize Now
   (`POST /api/summarizer/trigger`).

## Yang sudah terverifikasi lokal

- Skema Prisma + migrasi + seed (PostgreSQL lokal): 2 sesi, 2 grup,
  9 pesan, 1 laporan.
- Webhook Fonnte menyimpan pesan grup dan menolak duplikat
  (idempotency_key) — teruji dengan payload contoh.
- Dashboard + API login, sesi, grup, pesan, trigger ringkasan,
  settings terenkripsi, test Gemini/R2, rotasi API key, dan endpoint cron.

## Yang masih perlu saat deploy sungguhan

1. **Supabase**: buat project, salin connection string pooler ke
   `DATABASE_URL`, terapkan migrasi (`prisma migrate deploy`), lalu
   deploy Next.js ke Cloudflare Workers (`@opennextjs/cloudflare`) atau
   VPS biasa (Dockerfile di `deploy/` repo CakraHR bisa diadaptasi).
2. **Cloudflare**: buat bucket R2 `wa-pulse-media`, pasang binding
   `MEDIA_BUCKET`, set env `CRON_SECRET`, `FONNTE_TOKEN` (per sesi di
   database lebih baik), `GEMINI_API_KEY` via halaman Settings.
3. **Baileys di VPS**: engine Baileys tidak bisa jalan di Workers —
   jalankan bridge Baileys (`otomasi-wa-baileys`) di VPS kecil dan
   arahkan webhooknya ke Worker; atau pakai Fonnte penuh tanpa VPS
   sama sekali (cukup hubungkan device token per sesi).
4. **Custom worker entry untuk Cron**: bungkus worker hasil OpenNext
   dengan handler `scheduled()` yang memanggil `POST /api/cron`
   memakai header `x-cron-secret` — pola standar OpenNext custom entry.
