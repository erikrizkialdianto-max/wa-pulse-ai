# WA-Pulse AI

WhatsApp API Gateway & AI Group Summarizer: dashboard multi-sesi,
penerima webhook WhatsApp (Fonnte cloud atau bridge Baileys), penyimpanan
pesan & media, rangkuman grup otomatis berbasis Gemini, dan pengiriman
notifikasi — dengan target deploy Cloudflare Workers + Supabase + R2.

Alur: pesan grup masuk → webhook → simpan media (R2/lokal) + log pesan
(PostgreSQL/Supabase) → cron/manual memicu Gemini → laporan terstruktur
tersimpan → terkirim balik ke WhatsApp lewat engine sesi (Fonnte/Baileys).

## Menjalankan lokal

Prasyarat: PostgreSQL (lokal/WSL) dan Node.js 24+.

```bash
cp .env.example .env        # isi DATABASE_URL + ADMIN_PASSWORD
npm install
npx prisma migrate dev      # buat tabel dari prisma/schema.prisma
npm run db:seed             # data demo: 2 sesi, 2 grup, pesan, 1 laporan
npm run dev                 # dashboard di http://localhost:3000
npm run scheduler           # daemon opsional: sinkron status bridge + rangkuman terjadwal (terminal lain)
```

Login dashboard: `admin` / kata sandi dari `ADMIN_PASSWORD` di `.env`.

## Konfigurasi penting

- **Fonnte** — per sesi: engine `FONNTE` + device token (terenkripsi di
  database). Webhook diarahkan ke `POST /api/webhooks/fonnte`. Di Fonnte,
  aktifkan **Auto-Read** pada device agar webhook bekerja.
- **Gemini** — diatur di halaman Settings (tab AI), terenkripsi, dengan
  tombol Test Connection. Model default `gemini-3.5-flash-lite`
  (model 2.5 sudah retired untuk pengguna baru).
- **R2** — diatur di Settings (tab Storage); bila kosong, media disimpan
  lokal dan disajikan lewat `/api/media/...`.
- **Cron** — `POST /api/cron` (header `x-cron-secret: $CRON_SECRET`)
  menjalankan rangkuman grup yang jadwalnya cocok (WIB). Di Cloudflare
  Workers dipicu Cron Trigger (`wrangler.jsonc`); di VPS/local pakai
  scheduler biasa. Lihat `docs/CLOUDFLARE.md`.

## Struktur

- `app/` — halaman dashboard (Overview, Sessions, AI Summarizer,
  Live Logs, Webhooks & API, Settings) + route handler API.
- `lib/whatsapp/` — provider Fonnte + dispatcher pengiriman per engine.
- `lib/ai.ts` — Gemini (ringkasan terstruktur + vision), `lib/storage.ts`
  — R2/lokal, `lib/summarizer.ts` — logika rangkum bersama (tombol & cron).
- `prisma/` — skema PostgreSQL (Session, GroupConfig, MessageLog,
  SummaryReport, SystemSetting) + seed demo.
