import type { Session } from "@prisma/client";
import { decryptSecret } from "@/lib/crypto";
import { getSettings } from "@/lib/settings";
import { normalizePhoneTarget, sendFonnteText } from "@/lib/whatsapp/fonnte";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Kirim pesan WhatsApp lewat engine sesi:
 * - FONNTE: langsung ke api.fonnte.com/send dengan device token sesi/env.
 * - BAILEYS: diteruskan ke bridge lokal WA_BRIDGE_URL (/send) bila diatur.
 * Jeda antar-pengiriman mengikuti rate limit di Settings (anti-ban).
 */
export async function sendViaSession(session: Session, target: string, message: string): Promise<void> {
  const settings = await getSettings();
  const delay = settings.delayMinMs + Math.random() * Math.max(0, settings.delayMaxMs - settings.delayMinMs);
  if (delay > 0) await sleep(delay);

  if (session.engine === "FONNTE") {
    const token = decryptSecret(session.fonnteToken) || process.env.FONNTE_TOKEN || "";
    if (!token) throw new Error("Token Fonnte sesi ini belum diatur.");
    const normalized = target.endsWith("@g.us") ? target : normalizePhoneTarget(target);
    const result = await sendFonnteText({ token, target: normalized, message });
    if (!result.ok) {
      throw new Error(`Fonnte menolak pengiriman (HTTP ${result.status}): ${JSON.stringify(result.body)?.slice(0, 200)}`);
    }
    return;
  }

  const bridgeUrl = process.env.WA_BRIDGE_URL;
  if (bridgeUrl) {
    const res = await fetch(`${bridgeUrl.replace(/\/$/, "")}/send`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(process.env.WA_BRIDGE_TOKEN ? { "X-Bridge-Token": process.env.WA_BRIDGE_TOKEN } : {}),
      },
      body: JSON.stringify({ chatId: target, message, session: session.bridgeSessionId || "default" }),
    });
    if (!res.ok) throw new Error(`Bridge menolak pengiriman (HTTP ${res.status})`);
    return;
  }

  throw new Error("Engine Baileys belum terhubung: atur WA_BRIDGE_URL ke bridge lokal, atau gunakan engine FONNTE.");
}
