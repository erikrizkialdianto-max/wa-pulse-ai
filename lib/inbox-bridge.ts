import crypto from "node:crypto";

/**
 * Jembatan WaPulse → CakraInbox: pesan personal (bukan grup internal)
 * diteruskan sebagai event percakapan prospek. Ditandatangani HMAC dengan
 * INBOX_BRIDGE_SECRET; kosong = jembatan mati (perilaku lama).
 */
export interface InboxBridgeEvent {
  event: "message";
  externalId: string;
  phone: string;
  senderName: string;
  text: string;
  timestamp: string;
  fromMe: boolean;
  /** Media lampiran sebagai base64 (dibatasi pengirim, divalidasi penerima). */
  media?: {
    mediaType: "image" | "document" | "audio";
    fileName: string;
    base64: string;
  };
}

export function inboxBridgeConfig(): { url: string; secret: string } {
  return {
    url: (process.env.INBOX_BRIDGE_URL || "").replace(/\/$/, ""),
    secret: process.env.INBOX_BRIDGE_SECRET || "",
  };
}

export function signInboxPayload(secret: string, body: string): string {
  return crypto.createHmac("sha256", secret).update(body).digest("hex");
}

export function verifyInboxSignature(secret: string, body: string, signature: string | null): boolean {
  if (!secret || !signature) return false;
  const expected = signInboxPayload(secret, body);
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Kirim satu event ke CakraInbox (fire-and-forget dari jalur ingestion). */
export async function forwardToInbox(evt: InboxBridgeEvent): Promise<boolean> {
  const { url, secret } = inboxBridgeConfig();
  if (!url || !secret) return false;
  try {
    const body = JSON.stringify(evt);
    const res = await fetch(url + "/api/inbox/events", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Inbox-Signature": signInboxPayload(secret, body),
      },
      body,
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) console.warn(`[inbox-bridge] HTTP ${res.status} untuk ${evt.externalId}`);
    return res.ok;
  } catch (e) {
    console.warn("[inbox-bridge] gagal kirim:", e instanceof Error ? e.message : e);
    return false;
  }
}
