import { randomUUID } from "node:crypto";
import { bridgeRequest } from "@/lib/bridge";
import { db } from "@/lib/db";

export interface QrGateState {
  state: "connected" | "scanning" | "offline";
  qrDataUrl: string | null;
  sessionName: string | null;
  phoneNumber: string | null;
}

/**
 * Status gerbang QR dari bridge Baileys. Terhubung (WORKING) SENDIRI
 * bukan bukti login lagi: cookie wa_token hanya diterbitkan ke browser
 * yang memegang pra-cookie (wa_preauth) yang diterbitkan SEBELUM
 * pairing selesai — browser itulah yang menampilkan QR dan menyaksikan
 * scan. Browser lain yang datang setelah connected tidak dapat klaim.
 */
let connectedSince: number | null = null;
const preauthIssuedAt = new Map<string, number>();

function prunePreauth(now: number): void {
  for (const [id, at] of preauthIssuedAt) {
    if (now - at > 30 * 60_000) preauthIssuedAt.delete(id);
  }
}

/** Terbitkan pra-cookie untuk browser yang sedang menunggu QR. */
export function issueQrPreauth(): string {
  const now = Date.now();
  prunePreauth(now);
  const id = randomUUID();
  preauthIssuedAt.set(id, now);
  return id;
}

export function hasQrPreauth(id: string | null | undefined): boolean {
  if (!id) return false;
  prunePreauth(Date.now());
  return preauthIssuedAt.has(id);
}

/** Klaim cookie login: hanya untuk pra-cookie yang terbit sebelum
 *  pairing terhubung (browser yang menyaksikan QR). Sekali pakai. */
export function consumeQrPreauthBeforeConnect(id: string | null | undefined): boolean {
  if (!id || !connectedSince) return false;
  prunePreauth(Date.now());
  const at = preauthIssuedAt.get(id);
  if (!at || at > connectedSince) return false;
  preauthIssuedAt.delete(id);
  return true;
}
// Cache singkat: gerbang login mem-poll endpoint ini terus-menerus dan
// setiap panggilan juga menulis status sesi ke DB. Tanpa cache, poll
// beruntun saat history-sync berat bisa terasa menggantung di UI.
let gateCache: { at: number; value: QrGateState } | null = null;

export async function getQrGateState(): Promise<QrGateState> {
  if (gateCache && Date.now() - gateCache.at < 800) return gateCache.value;
  const value = await computeQrGateState();
  gateCache = { at: Date.now(), value };
  return value;
}

async function computeQrGateState(): Promise<QrGateState> {
  try {
    const { json } = await bridgeRequest("GET", "/api/status");
    const sessions = (json?.sessions ?? []) as Array<{
      id: string; name: string; status: string; me?: { id: string } | null; qrDataUrl?: string | null;
    }>;
    const working = sessions.find((s) => s.status === "WORKING");
    if (working) {
      if (!connectedSince) connectedSince = Date.now();
      const phoneNumber = working.me?.id?.split(":")[0].split("@")[0] ?? null;
      // Siapa pun yang scan QR dan terhubung: nomornya tercatat di DB.
      // Di LATAR: jawaban "connected" tidak boleh menunggu antrean DB
      // (tepat setelah pairing, pool sedang diserbu panen kontak/history).
      if (phoneNumber) {
        void (async () => {
          // Setiap nomor mempunyai Session sendiri: gerbang hanya
          // menandai sesi MILIK nomor ini sebagai WORKING. Pembuatan
          // sesi baru (beserta salinan settingannya) adalah tugas
          // syncSessionIdentity di layanan Baileys saat soket terbuka —
          // di sini tidak pernah menimpa nomor sesi lain.
          const mine = await db.session.findFirst({
            where: { engine: "BAILEYS", phoneNumber },
            orderBy: { createdAt: "asc" },
            select: { id: true },
          }).catch(() => null);
          if (!mine) return;
          await db.session.update({
            where: { id: mine.id },
            data: { bridgeSessionId: working.id, status: "WORKING" },
          }).catch(() => null);
        })().catch(() => null);
      }
      return { state: "connected", qrDataUrl: null, sessionName: working.name, phoneNumber };
    }
    connectedSince = null;
    const scanning = sessions.find((s) => s.status === "SCAN_QR_CODE" || s.status === "STARTING");
    if (scanning) {
      // Hanya sesi yang sedang WORKING yang berubah statusnya — sesi
      // nomor lain tidak ikut tersentuh saat satu nomor pairing ulang.
      void db.session.updateMany({
        where: { engine: "BAILEYS", status: "WORKING" },
        data: { status: "SCAN_QR_CODE" },
      }).catch(() => null);
      return { state: "scanning", qrDataUrl: scanning.qrDataUrl ?? null, sessionName: scanning.name, phoneNumber: null };
    }
    return { state: "offline", qrDataUrl: null, sessionName: sessions[0]?.name ?? null, phoneNumber: null };
  } catch {
    return { state: "offline", qrDataUrl: null, sessionName: null, phoneNumber: null };
  }
}
