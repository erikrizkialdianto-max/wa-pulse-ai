# Error tracking lokal dengan GlitchTip (kompatibel Sentry)

WaPulse sudah terintegrasi dengan `@sentry/nextjs` (error tracking +
tracing), tetapi **nonaktif sampai DSN diisi**. DSN bisa menunjuk ke
GlitchTip self-host di mesin yang sama, sehingga data error tidak
pernah keluar mesin.

## Menjalankan GlitchTip

Prasyarat: Docker Desktop terpasang (WSL2 aktif).

```powershell
docker compose -f docker-compose.glitchtip.yml up -d
```

1. Ganti `SECRET_KEY` dan password di `docker-compose.glitchtip.yml`
   sebelum menjalankan pertama kali. Perintah migrasi/server mengikuti
   dokumentasi resmi GlitchTip untuk versi image yang dipakai —
   compose di repo ini adalah titik awal.
2. Buka `http://127.0.0.1:8001`, buat akun admin, organisasi, lalu
   project bertipe **Browser/Next.js** (atau Python/Node untuk server).
3. Salin **DSN** dari halaman project (format:
   `http://<public-key>@127.0.0.1:8001/<project-id>`).
   Public key pada DSN memang terekspos ke browser — itu desain Sentry/GlitchTip.

## Mengaktifkan di WaPulse

Tambahkan ke `.env.local` (tidak pernah di-commit):

```dotenv
NEXT_PUBLIC_SENTRY_DSN=http://<public-key>@127.0.0.1:8001/<project-id>
```

Lalu rebuild + restart lewat autostart (`npm run build`, jalankan
`Documents\autostart\start-dev-services.ps1`). CSP `connect-src`
otomatis mengizinkan origin DSN tersebut.

## Yang terkirim & yang tidak

- Terkirim (server + browser): error/stack trace, span tracing
  (sampling dev 1.0, produksi 0.1), dan `console.warn/error` saja.
- Tidak dikirim: Session Replay **nonaktif**, `userInfo`/cookies/body
  request dimatikan lewat `dataCollection` (`userInfo:false,
  cookies:false, httpBodies:[]`), dan `beforeSend` menghapus data
  request di server. Nilai sensitif (password/token) selalu disaring SDK.
- Source maps produksi tidak diunggah dari build ini (butuh
  `SENTRY_AUTH_TOKEN` + org/project; GlitchTip umumnya menerima
  stack trace tanpa source maps untuk pemakaian lokal).
