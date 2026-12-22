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
  meLid: string | null;
  groups: InternalGroup[];
  intentionalStop: boolean;
  starting: boolean;
  lastStartAt: number;
  failCount: number;
}

const globalForBaileys = globalThis as unknown as { __waPulseBaileys?: ServiceState };

function state(): ServiceState {
  if (!globalForBaileys.__waPulseBaileys) {
    globalForBaileys.__waPulseBaileys = {
      sock: null,
      status: "STOPPED",
      qrDataUrl: null,
      meId: null,
      meLid: null,
      groups: [],
      intentionalStop: true,
      starting: false,
      lastStartAt: 0,
      failCount: 0,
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
  if (!jid || !key?.id || !jid.endsWith("@g.us")) return false;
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
  // Paket history-sync dari WhatsApp (datang saat perangkat pertama tertaut
  // atau tersambung ulang): simpan pesan grup terpantau yang ikut di dalamnya.
  sock.ev.on("history.set", async ({ messages }: { messages: any[] }) => {
    for (const msg of messages ?? []) {
      await storeMessage(msg).catch(() => null);
    }
  });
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
  const session = await db.session.findFirst({ where: { engine: "BAILEYS" }, orderBy: { createdAt: "asc" } }).catch(() => null);
  if (!session) return 0;

  // Baileys v7: fetchMessageHistory(count, oldestMsgKey, oldestMsgTimestamp)
  // meminta history-sync on-demand; hasilnya masuk lewat messages.upsert /
  // history.set. Jangkar harus key pesan ASLI — server WA menolak key kosong.
  // Strategi: mundur berurutan dari pesan tersimpan paling lama; berhenti
  // bila satu putaran tidak menambah pesan baru. Tanpa pesan tersimpan sama
  // sekali, tidak ada jangkar valid sehingga tidak bisa ditarik ke belakang
  // (pesan live pertama yang masuk menjadi jangkar berikutnya).
  let requested = 0;
  try {
    for (let round = 0; round < 5; round++) {
      const oldest = await db.messageLog.findFirst({
        where: { sessionId: session.id, groupJid: jid, externalId: { not: null } },
        orderBy: { timestamp: "asc" },
      });
      if (!oldest?.externalId) break;
      const before = await db.messageLog.count({ where: { sessionId: session.id, groupJid: jid } });
      const digits = (v: string) => v.replace(/[^0-9]/g, "");
      const senderDigits = digits(oldest.senderNumber ?? "");
      const fromMe = Boolean(
        senderDigits &&
        [s.meId, s.meLid].some((own) => own && digits(own.split("@")[0].split(":")[0]) === senderDigits),
      );
      await s.sock.fetchMessageHistory(count, { remoteJid: jid, fromMe, id: oldest.externalId }, oldest.timestamp.getTime());
      requested++;
      await new Promise((r) => setTimeout(r, 4000));
      const after = await db.messageLog.count({ where: { sessionId: session.id, groupJid: jid } });
      if (after <= before) break;
    }
  } catch (e) {
    console.warn(`[baileys-internal] sync riwayat ${jid} gagal:`, e instanceof Error ? e.message : e);
  }
  return requested;
}

/** Mulai koneksi Baileys internal bila belum berjalan. Aman dipanggil berulang. */
export async function ensureBaileysStarted(): Promise<void> {
  const s = state();
  if (s.sock || s.starting) return;
  // Jeda antarpercobaan (backoff eksponensial s.d. 120 dtk): restart dari
  // timer close + polling status bisa balapan membuka dua soket dengan
  // kredensial sama, dan reconnect terlalu cepat membuat WhatsApp menolak
  // login (loop "logging in → Connection Failure").
  const backoffMs = Math.min(120000, 15000 * 2 ** s.failCount);
  if (Date.now() - s.lastStartAt < backoffMs) return;
  s.lastStartAt = Date.now();
  s.starting = true;
  s.intentionalStop = false;
  try {
    const mod: any = await import("@whiskeysockets/baileys");
    const makeWASocket = mod.default;
    const { useMultiFileAuthState: createAuthState, DisconnectReason, fetchLatestBaileysVersion } = mod;

    s.status = "STARTING";
    const authDir = path.join(process.cwd(), "storage", "baileys-auth", "default");
    fs.mkdirSync(authDir, { recursive: true });
    const { state: authState, saveCreds } = await createAuthState(authDir);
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
        s.failCount = 0;
        s.status = "WORKING";
        s.qrDataUrl = null;
        s.meId = sock.user?.id ?? null;
        s.meLid = sock.user?.lid ?? null;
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
          s.failCount++;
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
