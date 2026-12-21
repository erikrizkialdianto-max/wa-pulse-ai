import fs from "node:fs";
import path from "node:path";
import QRCode from "qrcode";
import { db } from "@/lib/db";

/**
 * Layanan Baileys INTERNAL WA-Pulse (tanpa proses/proyek terpisah di port 3100).
 *
 * - QR pairing digenerate di sini; siapa yang memindai QR dan terhubung,
 *   nomornya tercatat otomatis (lihat lib/qr-gate.ts).
 * - Daftar grup diambil dari sock.groupFetchAllParticipating().
 * - Pesan grup hanya disimpan bila grup itu sudah dipilih/dipantau
 *   (ada GroupConfig), sesuai pengaturan di halaman AI Summarizer.
 */

export interface InternalSessionState {
  id: string;
  name: string;
  status: string;
  me: { id: string } | null;
  qrDataUrl: string | null;
}

export interface InternalGroup {
  id: string;
  name: string;
  participants: number;
}

interface ServiceState {
  sock: any;
  status: string;
  qrDataUrl: string | null;
  meId: string | null;
  groups: InternalGroup[];
  intentionalStop: boolean;
  starting: boolean;
}

const globalForBaileys = globalThis as unknown as { __waPulseBaileys?: ServiceState };

function state(): ServiceState {
  if (!globalForBaileys.__waPulseBaileys) {
    globalForBaileys.__waPulseBaileys = {
      sock: null,
      status: "STOPPED",
      qrDataUrl: null,
      meId: null,
      groups: [],
      intentionalStop: true,
      starting: false,
    };
  }
  return globalForBaileys.__waPulseBaileys;
}

export function getInternalSession(): InternalSessionState {
  const s = state();
  return {
    id: "internal-default",
    name: "Default",
    status: s.status,
    me: s.meId ? { id: s.meId } : null,
    qrDataUrl: s.status === "WORKING" ? null : s.qrDataUrl,
  };
}

async function refreshGroups(sock: any) {
  try {
    const all = await sock.groupFetchAllParticipating();
    state().groups = Object.values(all).map((g: any) => ({
      id: g.id as string,
      name: (g.subject || g.name || "") as string,
      participants: Object.keys(g.participants ?? {}).length,
    }));
  } catch {
    /* grup diisi ulang nanti */
  }
}

async function storeMessage(msg: any): Promise<boolean> {
  const key = msg?.key;
  const jid: string | undefined = key?.remoteJid;
  if (!jid || !key?.id || !jid.endsWith("@g.us") || key.fromMe) return false;
  const session = await db.session.findFirst({
    where: { engine: "BAILEYS" },
    orderBy: { createdAt: "asc" },
  });
  if (!session) return false;
  const group = await db.groupConfig.findUnique({
    where: { sessionId_groupJid: { sessionId: session.id, groupJid: jid } },
  });
  if (!group) return false; // hanya grup terpilih yang disimpan
  const content: string =
    msg.message?.conversation ||
    msg.message?.extendedTextMessage?.text ||
    msg.message?.imageMessage?.caption ||
    msg.message?.videoMessage?.caption ||
    "";
  const finalContent = content.trim() || "[media tanpa teks]";
  if (!finalContent) return false;
  const senderNumber = (key.participant || key.remoteJid || "").split("@")[0].split(":")[0];
  await db.messageLog.upsert({
    where: { sessionId_externalId: { sessionId: session.id, externalId: msg.key.id } },
    create: {
      sessionId: session.id,
      groupConfigId: group.id,
      groupJid: jid,
      externalId: msg.key.id,
      senderNumber,
      senderName: msg.pushName || senderNumber,
      messageType: msg.message?.imageMessage ? "IMAGE" : msg.message?.videoMessage ? "VIDEO" : "TEXT",
      content: finalContent,
      timestamp: new Date((msg.messageTimestamp ?? Math.floor(Date.now() / 1000)) * 1000),
    },
    update: {},
  }).catch(() => null);
  return true;
}

async function handleIncoming(sock: any) {
  sock.ev.on("messages.upsert", async ({ messages, type }: { messages: any[]; type?: string }) => {
    for (const msg of messages) {
      const jid: string | undefined = msg?.key?.remoteJid;
      const saved = await storeMessage(msg).catch(() => false);
      if (jid?.endsWith("@g.us")) {
        console.log(`[baileys-internal] pesan grup ${jid} (type=${type ?? "?"}) tersimpan=${saved}`);
      }
    }
  });
}

/**
 * Tarik riwayat pesan terbaru satu grup (dipanggil saat grup diaktifkan
 * lewat tombol Pantau) lalu simpan yang belum ada. Best-effort: bila
 * server WhatsApp menolak, pesan live tetap tersimpan seperti biasa.
 */
export async function syncGroupHistory(jid: string, count = 100): Promise<number> {
  const s = state();
  if (!s.sock || s.status !== "WORKING") return 0;
  try {
    // Baileys v7: fetchMessageHistory(count, oldestMsgKey, oldestMsgTimestamp)
    // meminta history-sync on-demand ke server WA; pesan hasil sync masuk
    // lewat messages.upsert (type "append") dan disimpan handleIncoming.
    const session = await db.session.findFirst({ where: { engine: "BAILEYS" }, orderBy: { createdAt: "asc" } });
    const latest = session
      ? await db.messageLog.findFirst({ where: { sessionId: session.id, groupJid: jid }, orderBy: { timestamp: "desc" } })
      : null;
    const oldestKey: any = latest?.externalId
      ? { remoteJid: jid, fromMe: false, id: latest.externalId }
      : { remoteJid: jid, fromMe: false, id: "" };
    const oldestTs = latest ? latest.timestamp.getTime() : Date.now();
    await s.sock.fetchMessageHistory(count, oldestKey, oldestTs);
    return 1; // permintaan terkirim; penyimpanan terjadi asinkron via events
  } catch (e) {
    console.warn(`[baileys-internal] sync riwayat ${jid} gagal:`, e instanceof Error ? e.message : e);
    return 0;
  }
}

/** Mulai koneksi Baileys internal bila belum berjalan. Aman dipanggil berulang. */
export async function ensureBaileysStarted(): Promise<void> {
  const s = state();
  if (s.sock || s.starting) return;
  s.starting = true;
  s.intentionalStop = false;
  try {
    const mod: any = await import("@whiskeysockets/baileys");
    const makeWASocket = mod.default;
    const { useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } = mod;

    s.status = "STARTING";
    const authDir = path.join(process.cwd(), "storage", "baileys-auth", "default");
    fs.mkdirSync(authDir, { recursive: true });
    const { state: authState, saveCreds } = await useMultiFileAuthState(authDir);
    let version: any;
    try {
      version = (await Promise.race([
        fetchLatestBaileysVersion(),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout versi")), 4000)),
      ])).version;
    } catch {
      version = undefined; // pakai versi bawaan Baileys bila gagal/timeout
    }

    const sock = makeWASocket({ auth: authState, version, printQRInTerminal: false });
    s.sock = sock;
    s.status = "STARTING";

    sock.ev.on("creds.update", saveCreds);
    sock.ev.on("connection.update", async (update: any) => {
      const { connection, lastDisconnect, qr } = update;
      if (qr) {
        s.status = "SCAN_QR_CODE";
        s.qrDataUrl = await QRCode.toDataURL(qr, { margin: 1 }).catch(() => null);
      }
      if (connection === "open") {
        s.status = "WORKING";
        s.qrDataUrl = null;
        s.meId = sock.user?.id ?? null;
        void refreshGroups(sock);
      }
      if (connection === "close") {
        const code = (lastDisconnect?.error as any)?.output?.statusCode;
        const loggedOut = code === DisconnectReason?.loggedOut;
        s.sock = null;
        s.meId = null;
        if (s.intentionalStop) {
          s.status = "STOPPED";
        } else if (loggedOut) {
          s.status = "FAILED";
          s.qrDataUrl = null;
        } else {
          s.status = "STARTING";
          setTimeout(() => { void ensureBaileysStarted(); }, 3000);
        }
      }
    });

    await handleIncoming(sock);
  } catch (e) {
    state().status = "FAILED";
    console.error("[baileys-internal] gagal start:", e instanceof Error ? e.message : e);
  } finally {
    state().starting = false;
  }
}

export async function stopBaileys() {
  const s = state();
  s.intentionalStop = true;
  s.status = "STOPPED";
  s.qrDataUrl = null;
  try { s.sock?.end?.(undefined); } catch { /* abaikan */ }
  s.sock = null;
}

export async function logoutBaileys() {
  const s = state();
  s.intentionalStop = true;
  s.status = "STOPPED";
  s.qrDataUrl = null;
  s.meId = null;
  const sock = s.sock;
  s.sock = null;
  try { await sock?.logout?.(); } catch { /* abaikan */ }
}

export async function getInternalGroups(): Promise<InternalGroup[]> {
  const s = state();
  if (s.status === "WORKING" && s.sock) await refreshGroups(s.sock);
  return s.groups;
}

export async function sendInternalText(target: string, text: string): Promise<void> {
  const s = state();
  if (!s.sock || s.status !== "WORKING") throw new Error("Sesi WhatsApp internal belum terhubung.");
  const jid = target.endsWith("@g.us") || target.endsWith("@s.whatsapp.net")
    ? target
    : `${target.replace(/[^0-9]/g, "")}@s.whatsapp.net`;
  await s.sock.sendMessage(jid, { text });
}
