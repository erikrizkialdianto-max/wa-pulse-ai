# Deploy WA-Pulse AI — Vercel + Supabase (Fonnte full-cloud)

Arsitektur cloud: Vercel menjalankan dashboard + API + webhook Fonnte +
AI summarizer; Supabase (PostgreSQL) menyimpan data. **Baileys hanya hidup
di laptop lokal** — di Vercel fungsi `ensureBaileysStarted` nonaktif
(guard `process.env.VERCEL`), gerbang QR menampilkan mode offline, dan
login dashboard memakai password admin.

## 1. Buat project Supabase

1. Buka https://supabase.com/dashboard → **New project** (region terdekat, mis. Singapore `ap-southeast-1`).
2. Catat **database password** yang Anda buat (simpan di password manager).
3. Setelah project aktif: **Settings → Database → Connection string**.
   Ambil dua URI:
   - **Direct connection** (port 5432) — untuk migrasi `prisma db push`.
   - **Transaction pooler** (port 6543) — untuk `DATABASE_URL` runtime di Vercel (tambahkan `?pgbouncer=true`).
4. Tulis connection string direct ke file lokal (jangan commit, jangan tempel di chat):

   ```
   C:\Users\EliteBook\wa-pulse-ai\.env.supabase
   DATABASE_URL_SB=<uri-direct-5432>
   ```

   File ini masuk `.gitignore` pola `.env.*` lokal — pastikan tidak ter-track (`git status` harus bersih dari file ini).

## 2. Migrasi skema (dari laptop ini, sekali)

```powershell
$sb = (Get-Content .env.supabase | Select-String '^DATABASE_URL_SB=').Line -replace '^DATABASE_URL_SB=',''
$env:DATABASE_URL = $sb
npx prisma db push
npx prisma generate
```

## 3. Deploy ke Vercel

Opsi dashboard (paling mudah): vercel.com → **Add New Project** → import repo
`wa-pulse-ai` → Framework Next.js terdeteksi otomatis (build command ada di
`vercel.json`) → sebelum Deploy, isi Environment Variables berikut:

| Variable | Nilai |
|---|---|
| `DATABASE_URL` | URI **pooler 6543** + `?pgbouncer=true` |
| `ADMIN_USER` | `admin` |
| `ADMIN_PASSWORD` | kata sandi admin yang kuat (baru, khusus cloud) |
| `ENCRYPTION_KEY` | 32+ karakter acak khusus cloud (jangan pakai yang lokal) |
| `CRON_SECRET` | acak panjang (dipakai Vercel Cron + scheduler lokal) |
| `API_KEY` | opsional, kosongkan bila belum perlu |
| `OPENROUTER_API_KEY` | kunci OpenRouter Anda (sama seperti lokal boleh) |
| `KPI_SYNC_TOKEN` | token bersama CakraHR → WA-Pulse (sama dengan di `.env` CakraHR) |
| `FONNTE_TOKEN` | opsional; token per sesi Fonnte juga bisa diatur dari halaman Sessions |

Lalu **Deploy**. Cron harian 17:00 WIB (`0 10 * * *` UTC) sudah terdaftar di `vercel.json`
dan memanggil `/api/cron` dengan Bearer `CRON_SECRET` otomatis.

## 4. Arahkan Fonnte ke cloud

1. Daftarkan nomor WA di fonnte.com (atau pakai nomor yang sudah ada), buat sesi.
2. Di dashboard WA-Pulse (Vercel): **Sessions → buat sesi engine Fonnte**, tempel token device.
3. Di dashboard Fonnte: set **webhook URL** ke `https://<domain-vercel-anda>/api/webhooks/fonnte`.
4. Di **AI Summarizer**: aktifkan grup yang dirangkum + jamnya; rangkuman manual berhenti di
   analisa, lalu **Kirim ke WA** ke nomor tujuan (atau nomor sesi bila penerima kosong).

## 5. Verifikasi

```bash
curl -s https://<domain>/api/health        # tidak ada route health khusus WA-Pulse; gunakan:
curl -s -o /dev/null -w "%{http_code}" https://<domain>/login?password=1   # 200
# login admin → Overview terisi dari Supabase; kirim pesan uji ke grup Fonnte → muncul di Live Logs
```

Catatan: data lokal (WA-Pulse di laptop) **tidak** otomatis ikut ke Supabase.
Bila ingin riwayat lama ikut, itu pekerjaan migrasi data terpisah.
