import { bridgeRequest } from "@/lib/bridge";
import { db } from "@/lib/db";

export interface QrGateState {
  state: "connected" | "scanning" | "offline";
  qrDataUrl: string | null;
  sessionName: string | null;
  phoneNumber: string | null;
}

/**
 * Status gerbang QR dari bridge Baileys: terhubung (WORKING) dipakai
 * sebagai bukti login dashboard WA-Pulse — tanpa kata sandi.
 */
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
      const phoneNumber = working.me?.id?.split(":")[0].split("@")[0] ?? null;
      // Siapa pun yang scan QR dan terhubung: nomornya tercatat di DB.
      // Di LATAR: jawaban "connected" tidak boleh menunggu antrean DB
      // (tepat setelah pairing, pool sedang diserbu panen kontak/history).
      if (phoneNumber) {
        void (async () => {
          const updated = await db.session.updateMany({
            where: { bridgeSessionId: { in: [working.id, "default"] } },
            data: { phoneNumber, status: "WORKING" },
          }).catch(() => ({ count: 0 }));
          if (!updated.count) {
            const first = await db.session.findFirst({
              where: { engine: "BAILEYS" },
              orderBy: { createdAt: "asc" },
            }).catch(() => null);
            if (first) {
              await db.session.update({
                where: { id: first.id },
                data: { bridgeSessionId: working.id, phoneNumber, status: "WORKING" },
              }).catch(() => null);
            }
          }
        })().catch(() => null);
      }
      return { state: "connected", qrDataUrl: null, sessionName: working.name, phoneNumber };
    }
    const scanning = sessions.find((s) => s.status === "SCAN_QR_CODE" || s.status === "STARTING");
    if (scanning) {
      void db.session.updateMany({
        where: { bridgeSessionId: scanning.id },
        data: { status: "SCAN_QR_CODE" },
      }).catch(() => null);
      return { state: "scanning", qrDataUrl: scanning.qrDataUrl ?? null, sessionName: scanning.name, phoneNumber: null };
    }
    return { state: "offline", qrDataUrl: null, sessionName: sessions[0]?.name ?? null, phoneNumber: null };
  } catch {
    return { state: "offline", qrDataUrl: null, sessionName: null, phoneNumber: null };
  }
}
