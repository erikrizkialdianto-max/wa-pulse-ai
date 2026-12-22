# WA-Pulse AI

WhatsApp API Gateway & AI Group Summarizer yang berjalan **lokal** di satu
mesin: dashboard multi-sesi, pembaca pesan grup WhatsApp real-time berbasis
**Baileys internal**, penyimpanan pesan & media asli, rangkuman grup AI
dua tahap dengan review sebelum kirim, sinkronisasi KPI dari CakraHR, dan
chatbot AI di dashboard — semuanya dioperasikan dari satu laptop.

Alur: pesan grup masuk (Baileys) → media asli diunduh & disimpan (R2/lokal),
teks/gambar/audio ditranskrip menjadi bahan teks → log pesan (PostgreSQL) →
ekstraksi terstruktur (tahap 1) → **Review Hasil** mengikuti Custom System
Prompt grup (tahap 2, kesimpulan) → **Simpan & Kirim ke WA** ke nomor tujuan
atau ke nomor bot sendiri.

> Keputusan arsitektur saat ini: **Baileys lokal adalah satu-satunya engine
> WhatsApp** (jalur Fonnte/Vercel ditinggalkan — Fonnte rawan banned dan
> Baileys tidak bisa hidup di serverless). Deploy cloud Vercel + Supabase
> pernah dicoba lalu dicabut; panduan historisnya ada di
> `docs/deploy-vercel-supabase.md`.

## Menjalankan lokal

Prasyarat: PostgreSQL lokal/WSL, Redis (WSL, untuk CakraHR), Node.js 24+.

```bash
cp .env.example .env        # isi DATABASE_URL + ADMIN_PASSWORD + CRON_SECRET
npm install
npx prisma db push          # buat tabel dari prisma/schema.prisma
npm run build
npm run start               # dashboard di http://127.0.0.1:3000
npm run scheduler           # daemon: sinkron status sesi + rangkuman terjadwal (terminal lain)
```

Login dashboard **hanya via QR WhatsApp** (tidak ada login password admin):
buka http://127.0.0.1:3000 → pindai QR dengan WhatsApp nomor bot
(Setelan → Perangkat Tertaut → Tautkan Perangkat) → dashboard langsung
terbuka dan nomor pemindai tercatat otomatis sebagai nomor sesi. Di CI,
test dashboard dilewati bila tidak ada sesi QR terhubung.

Urutan menyalakan semuanya setelah reboot + backup/restore: lihat
[`docs/runbook-operasional.md`](docs/runbook-operasional.md)
(`scripts/start-all.ps1`, `scripts/backup-db.ps1`, `scripts/restore-db.ps1`).
Cek kesehatan kapan saja: `GET /api/health` → `{"status":"ok","commit":"<hash>",…,"checks":{"database":true}}` (503 bila database mati).

## Fitur

- **Sessions** — sesi engine Baileys (lokal). Status, QR pairing, dan nomor
  tersinkron otomatis dari koneksi Baileys internal; daftar grup sesi
  termuat otomatis mengikuti nomor bot yang sedang login.
- **AI Summarizer** — pantau grup terpilih (pesan grup lain disaring keluar),
  jadwal rangkum per grup (preset atau jam manual WIB), auto-summarize
  terjadwal, dan alur dua tahap:
  1. **Summarize Now / Review Hasil** mengekstraksi data (prompt master) →
     tampil sebagai analisa di panel Hasil Rangkuman — pencarian kata kunci
     + rentang tanggal, statistik pesan/token per laporan.
  2. **Custom System Prompt** grup menentukan kesimpulan yang Anda mau;
     **Review Hasil** membuatnya tampil di panel (belum terkirim).
  3. **Simpan & Kirim ke WA** menyimpan prompt + nomor tujuan (nomor polos
     `08…` dinormalisasi otomatis; kosong = nomor bot sendiri), lalu
     mengirim kesimpulan.
- **Media terbaca AI** — gambar dibaca vision, voice note ditranskripsikan,
  video/gambar terdeteksi jenisnya; pesan beruntun ≤2 menit dari pengirim
  sama digabung sebelum AI. Idempotensi pesan dijamin unik per
  `(sessionId, externalId)` saat reconnect/backfill.
- **Live Logs** — aliran pesan masuk real-time dengan filter per grup,
  pencarian, dan filter tipe (teks/gambar/video/audio/dokumen/media);
  label nama grup di setiap baris agar data antar-grup tidak tercampur.
- **Chatbot AI** — widget chat di dashboard: tanya-jawab atas konteks
  laporan rangkuman + pesan grup tersimpan (dapat dibatasi per grup),
  dibatasi 20 pesan/menit. Tidak membalas apa pun di WhatsApp.
- **KPI CakraHR** — penerima sinkronisasi KPI dari CakraHR
  (`POST /api/kpi-sync`, Bearer `KPI_SYNC_TOKEN` bersama) + halaman KPI
  dengan filter periode dan perusahaan.
- **Retensi & alert** — log pesan mentah terangkum dibersihkan cron melewati
  masa simpan (Settings, default 30 hari; laporan tetap permanen); sesi
  Baileys putus >5 menit diperingatkan via Telegram bila dikonfigurasi
  (`TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID`), selain itu lewat log + banner
  dashboard.

## Konfigurasi penting

- **AI** — diatur di halaman Settings (terenkripsi di database), provider
  OpenRouter (model teks `OPENROUTER_API_KEY`) atau Gemini. Media dibaca
  model vision khusus (`OPENROUTER_VISION_MODEL`, default
  `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free`); audio/voice note lewat `input_audio`, video lewat `video_url`, PDF/dokumen teks dibaca isinya.
- **R2** — diatur di Settings (tab Storage) atau env `R2_*`; bila belum
  lengkap, media disimpan lokal di `storage/` dan disajikan lewat
  `/api/media/...`. Bucket saat ini: `cakrahr-attendance-photos` dipakai
  CakraHR; WA-Pulse memakai disk yang sama hanya bila dikonfigurasi di Settings.
- **Cron** — `POST /api/cron` (header `x-cron-secret: $CRON_SECRET` atau
  `Authorization: Bearer …`) menjalankan rangkuman grup yang jadwalnya
  cocok (WIB) + pembersihan retensi. Daemon lokal `npm run scheduler`
  memanggilnya tiap 30 detik.
- **KPI sync** — CakraHR mengirim batch KPI ke `POST /api/kpi-sync` dengan
  Bearer `KPI_SYNC_TOKEN` yang sama persis di kedua `.env`.

## Struktur

- `app/` — halaman dashboard (Overview, Sessions, AI Summarizer, Live Logs,
  KPI CakraHR, Webhooks & API, Settings) + route handler API.
- `lib/whatsapp/` — layanan Baileys internal (QR, unduh media, sinkron
  grup/riwayat) dan dispatcher pengiriman per engine.
- `lib/ai.ts` — ekstraksi terstruktur + kesimpulan + vision/transkripsi,
  `lib/ai-parse.ts` — parser toleran respons AI, `lib/storage.ts` —
  R2/lokal, `lib/summarizer.ts` — logika rangkum bersama (tombol & cron),
  `lib/repositories/` — akses data terpusat (Session/Group/Message/Report/KpiSync).
- `components/chat/` — widget chatbot dashboard.
- `prisma/` — skema PostgreSQL (Session, GroupConfig, MessageLog,
  SummaryReport, KpiSyncRecord, SystemSetting) + seed demo.
- `scripts/` — `scheduler.ts` (ticker), `start-all.ps1`, `backup-db.ps1`,
  `restore-db.ps1`.
- `e2e/` — Playwright (gerbang QR, dashboard, panel grup, KPI, filter log,
  widget chat); `tests/` — unit + integration Vitest.

## Test & CI

```bash
npm test          # unit + integration (butuh DATABASE_URL lokal)
npm run lint
npm run build
npm run test:e2e  # browser sungguhan; server harus jalan di :3000
```

GitHub Actions menjalankan lint → test (unit + integrasi PostgreSQL
service) → build → E2E pada setiap PR; `main` terproteksi (PR wajib,
check `check` hijau, tanpa force push). Merge ke `main` hanya setelah
persetujuan pemilik repo.
