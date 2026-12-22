import "dotenv/config";

/**
 * Daemon scheduler WA-Pulse (jalankan terpisah dari web server):
 *   npm run scheduler
 *
 * Ticker tipis: setiap 30 detik memanggil server utama — TIDAK membuka
 * koneksi Baileys sendiri (itu penyebab loop "Connection Failure" karena
 * dua soket berebut kredensial yang sama).
 * 1) GET  /api/whatsapp/qr-status — status sesi disinkronkan server utama
 *    ke database (termasuk nomor dari QR yang tertaut).
 * 2) POST /api/cron (header x-cron-secret) — rangkuman terjadwal grup
 *    auto-summarize dijalankan server utama yang memegang soket Baileys.
 */
const BASE = (process.env.WA_PULSE_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const CRON_SECRET = process.env.CRON_SECRET || "";

let warnedNoSecret = false;

async function tick() {
  try {
    await fetch(`${BASE}/api/whatsapp/qr-status`, { cache: "no-store" });
  } catch (e) {
    console.warn("[scheduler] status sesi gagal:", e instanceof Error ? e.message : e);
  }

  if (!CRON_SECRET) {
    if (!warnedNoSecret) {
      warnedNoSecret = true;
      console.warn("[scheduler] CRON_SECRET kosong — rangkuman terjadwal dilewati. Isi CRON_SECRET di .env (sama dengan yang dipakai server).");
    }
    return;
  }

  try {
    const res = await fetch(`${BASE}/api/cron`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-cron-secret": CRON_SECRET },
      body: JSON.stringify({}),
    });
    const json = (await res.json().catch(() => null)) as { ran?: number; results?: Array<{ groupName: string; ok: boolean; message: string }> } | null;
    for (const r of json?.results ?? []) {
      console.log(`[scheduler] ${r.groupName}: ${r.ok ? "berhasil" : "dilewati"} (${r.message})`);
    }
  } catch (e) {
    console.warn("[scheduler] cron gagal:", e instanceof Error ? e.message : e);
  }
}

console.log(`[scheduler] WA-Pulse scheduler aktif — memanggil ${BASE} tiap 30 detik`);
setInterval(() => { void tick(); }, 30000);
void tick();
