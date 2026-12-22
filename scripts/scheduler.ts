import "dotenv/config";
import { disconnectAlertDue, type DisconnectTracker } from "@/lib/disconnect-alert";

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
const disconnect: DisconnectTracker = { offlineSince: null, alerted: false };

/**
 * Peringatan sesi putus >5 menit: via Telegram bila token+chat id diatur,
 * selain itu cukup log persisten (banner dashboard tetap menampilkannya).
 * Fonnte SENGAJA tidak dipakai — keputusan pemilik meninggalkan Fonnte.
 */
async function maybeAlertDisconnect(state: string) {
  const now = Date.now();
  if (state === "connected") {
    disconnect.offlineSince = null;
    disconnect.alerted = false;
    return;
  }
  if (disconnect.offlineSince === null) disconnect.offlineSince = now;
  if (!disconnectAlertDue(disconnect, now)) return;

  const botToken = process.env.TELEGRAM_BOT_TOKEN || "";
  const chatId = process.env.TELEGRAM_CHAT_ID || "";
  const text = `WA-Pulse: sesi Baileys terputus sejak ${new Date(disconnect.offlineSince).toLocaleString("id-ID")}. Periksa http://127.0.0.1:3000 (mungkin perlu scan QR ulang).`;
  disconnect.alerted = true;

  if (!botToken || !chatId) {
    console.warn(`[scheduler] ALERT sesi putus >5 menit (Telegram belum diatur): ${text}`);
    return;
  }
  try {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text }),
    });
    console.log(`[scheduler] alert Telegram sesi putus terkirim: HTTP ${res.status}`);
    if (!res.ok) disconnect.alerted = false; // coba lagi tick berikutnya
  } catch (e) {
    disconnect.alerted = false;
    console.warn("[scheduler] alert Telegram gagal:", e instanceof Error ? e.message : e);
  }
}

async function tick() {
  try {
    const res = await fetch(`${BASE}/api/whatsapp/qr-status`, { cache: "no-store" });
    const json = (await res.json().catch(() => null)) as { state?: string } | null;
    await maybeAlertDisconnect(json?.state ?? "offline");
  } catch (e) {
    console.warn("[scheduler] status sesi gagal:", e instanceof Error ? e.message : e);
    await maybeAlertDisconnect("offline");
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
