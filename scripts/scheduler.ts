import "dotenv/config";
import { bridgeConfigured, bridgeRequest } from "@/lib/bridge";
import { cronMatches } from "@/lib/cron";
import { db } from "@/lib/db";
import { summarizeGroup } from "@/lib/summarizer";

/**
 * Daemon scheduler WA-Pulse (jalankan terpisah dari web server):
 *   npm run scheduler
 * Tugas per 30 detik:
 * 1) Sinkronkan status/QR/nomor sesi dari bridge Baileys ke database,
 *    agar halaman Sessions selalu segar tanpa menunggu ada yang membuka gerbang QR.
 * 2) Jalankan rangkuman terjadwal untuk grup yang isAutoSummarize=true
 *    dan scheduleCron-nya cocok dengan waktu sekarang (WIB).
 * Di Cloudflare Workers, tugas yang sama dipicu Cron Trigger ke POST /api/cron.
 */
const lastRunKey = new Map<string, string>();

async function syncBridgeStatuses() {
  if (!bridgeConfigured()) return;
  try {
    const { json } = await bridgeRequest("GET", "/api/status");
    for (const bs of (json?.sessions ?? []) as Array<{ id: string; status: string; me?: { id: string } | null; qrDataUrl?: string | null }>) {
      const data: Record<string, unknown> = { status: bs.status };
      if (bs.qrDataUrl) data.qrCode = bs.qrDataUrl;
      const phone = bs.me?.id?.split(":")[0].split("@")[0];
      if (phone) data.phoneNumber = phone;
      await db.session.updateMany({ where: { bridgeSessionId: bs.id }, data: data as never });
    }
  } catch (e) {
    console.warn("[scheduler] sinkron status bridge gagal:", e instanceof Error ? e.message : e);
  }
}

async function runDueSummaries() {
  const groups = await db.groupConfig.findMany({ where: { isAutoSummarize: true } });
  const now = new Date();
  for (const group of groups) {
    if (!cronMatches(group.scheduleCron, now)) continue;
    const key = `${group.id}@${now.toISOString().slice(0, 16)}`;
    if (lastRunKey.get(group.id) === key) continue;
    lastRunKey.set(group.id, key);
    try {
      const result = await summarizeGroup(group.id);
      console.log(`[scheduler] ${group.groupName}: ringkasan dibuat, sentToWa=${result.sentToWa}`);
    } catch (e) {
      console.log(`[scheduler] ${group.groupName}: dilewati (${e instanceof Error ? e.message : e})`);
    }
  }
}

async function tick() {
  await syncBridgeStatuses();
  await runDueSummaries();
}

console.log("[scheduler] WA-Pulse scheduler aktif (cek tiap 30 detik)");
setInterval(() => { void tick(); }, 30000);
void tick();
