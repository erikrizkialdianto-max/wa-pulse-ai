import fs from "node:fs";
import path from "node:path";
import QRCode from "qrcode";
import { db } from "@/lib/db";
import { findGroupBySessionAndJid, upsertGroup } from "@/lib/repositories/groups";
import { findContactName, findContactPair, queueContact } from "@/lib/repositories/contacts";
import { countByGroup, findOldestStored, storeMessage as storeMessageRecord } from "@/lib/repositories/messages";
import { findFirstBaileysSession, findSessionByPhone } from "@/lib/repositories/sessions";
import { analyzeMediaWithVision } from "@/lib/ai";
import { detectMedia, unwrapMessageContent } from "@/lib/media-detect";
import { getSettings } from "@/lib/settings";
import { storeMedia } from "@/lib/storage";
import { bumpTodayVersion } from "@/lib/redis";
import { forwardToInbox } from "@/lib/inbox-bridge";
import { todayWib } from "@/lib/today";

let downloadMediaMessage: any = null;

/**
 * Cache nama kontak dari event contacts Baileys, dikunci nomor HP dan
 * LID pengirim: nama info WhatsApp mengikuti nomornya (mis. nomor
 * 085175019595 -> "ErikRizki"), bukan angka LID mentah.
 */
const contactNameByNumber = new Map<string, string>();
const lastParticipantHarvestAt = new Map<string, number>();
function rememberContact(contact: any): void {
  const displayName = (contact?.name || contact?.notify || contact?.verifiedName || "").trim();
  const idJid = String(contact?.id ?? "");
  // Panen permanen ke tabel WaContact (lintas restart), bukan hanya memori.
  if (idJid.endsWith("@s.whatsapp.net")) {
    queueContact({
      phoneNumber: idJid,
      lidNumber: contact?.lid ?? null,
      pushName: displayName || null,
      source: "contacts",
    });
  }
  if (!displayName) return;
  for (const jid of [contact?.id, contact?.lid]) {
    const digits = String(jid ?? "").split("@")[0].split(":")[0].replace(/[^0-9]/g, "");
    if (digits) contactNameByNumber.set(digits, displayName);
  }
}
function contactNameFor(digitsValue: string): string {
  return contactNameByNumber.get(digitsValue) ?? "";
}

/** Nama info kontak untuk nomor/LID tertentu (untuk backfill & tampilan). */
export function getContactNameByNumber(digitsValue: string): string {
  return contactNameFor(digitsValue);
}

/**
 * Layanan Baileys INTERNAL WA-Pulse (tanpa proses/proyek terpisah di port 3100).
 *
 * - QR pairing digenerate di sini; siapa yang memindai QR dan terhubung,
 *   nomornya tercatat otomatis (lihat lib/qr-gate.ts).
 * - Daftar grup diambil dari sock.groupFetchAllParticipating().
 * - Satu soket aktif saja, terikat pada nomor yang sedang pairing:
 *   logout melepas ikatan sehingga nomor mana pun yang scan berikutnya
 *   menjadi pemilik soket baru; soket lama/asing ditolak handler-nya.
 * - Semua grup yang diikuti nomor aktif otomatis dibuatkan GroupConfig
 *   dan pesannya disimpan (live + history-sync) — tidak perlu lagi
 *   mengaktifkan satu per satu. Ringkasan AI tetap per grup sesuai
 *   tombol/permintaan pengguna.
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
  /** Nomor pemilik soket aktif (digit PN). Dilepas saat logout/401 agar
   *  nomor mana pun yang scan QR berikutnya menjadi pemilik baru. */
  activePhone: string | null;
  socketSeq: number;
  status: string;
  qrDataUrl: string | null;
  meId: string | null;
  meLid: string | null;
  groups: InternalGroup[];
  groupMetaCache: Map<string, { meta: any; at: number }>;
  intentionalStop: boolean;
  starting: boolean;
  lastStartAt: number;
  failCount: number;
  authClearPromise: Promise<unknown> | null;
}

const globalForBaileys = globalThis as unknown as { __waPulseBaileys?: ServiceState };

/**
 * Direktori kredensial Baileys. Default di dalam proyek
 * (storage/baileys-auth/default); untuk dev lokal arahkan
 * WA_BAILEYS_AUTH_DIR ke luar root proyek — belasan ribu berkas
 * sesi yang terus berubah membuat Turbopack thrashing.
 */
function baileysAuthDir(): string {
  const envDir = process.env.WA_BAILEYS_AUTH_DIR;
  return envDir ? path.resolve(envDir) : path.join(process.cwd(), "storage", "baileys-auth", "default");
}

function state(): ServiceState {
  if (!globalForBaileys.__waPulseBaileys) {
    globalForBaileys.__waPulseBaileys = {
      sock: null,
      activePhone: null,
      socketSeq: 0,
      status: "STOPPED",
      qrDataUrl: null,
      meId: null,
      meLid: null,
      groups: [],
      groupMetaCache: new Map(),
      intentionalStop: true,
      starting: false,
      lastStartAt: 0,
      failCount: 0,
      authClearPromise: null,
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

async function clearAuthDir(authDir: string): Promise<void> {
  const fsp = fs.promises;
  let names: string[];
  try {
    names = await fsp.readdir(authDir);
  } catch {
    return;
  }
  // Folder auth bisa belasan ribu berkas (kunci Signal per kontak):
  // hapus async ber-batch agar tidak memblokir respons logout.
  for (let i = 0; i < names.length; i += 200) {
    await Promise.all(
      names.slice(i, i + 200).map((n) => fsp.rm(path.join(authDir, n), { force: true, recursive: true }).catch(() => null)),
    );
  }
}

function phoneDigitsOf(value: unknown): string {
  return String(value ?? "").split(":")[0].split("@")[0].replace(/[^0-9]/g, "");
}

function phoneOfSock(sock: any): string {
  return phoneDigitsOf(sock?.user?.id ?? "");
}

/** Soket yang boleh memproses event hanyalah soket aktif saat ini, dan
 *  bila nomor pemiliknya sudah terikat, hanya untuk nomor itu. Soket
 *  lama (sudah digantikan) atau asing (kredensial nomor lain) ditolak. */
function isCurrentSock(sock: any): boolean {
  const s = state();
  if (s.sock !== sock) return false;
  const active = s.activePhone;
  if (active) {
    const phone = phoneOfSock(sock) || phoneDigitsOf(s.meId);
    if (phone && phone !== active) return false;
  }
  return true;
}

/** Cache GroupConfig per grup (TTL 5 menit): saat history-sync masuk
 *  ribuan pesan, satu query findUnique per pesan membanjiri DB dan
 *  membuat endpoint dashboard ikut menunggu. */
const groupConfigCache = new Map<string, { group: any; at: number }>();

/**
 * Cache sesi aktif per nomor: setiap nomor bot mempunyai Session
 * sendiri. Resolusi dari nomor soket; nomor baru dibuatkan sesi baru
 * dan settingan grupnya disalin otomatis dari sesi nomor pertama
 * (nomor bot awal), tidak perlu diatur manual per nomor.
 */
let activeSessionCache: { phone: string; session: any } | null = null;

async function resolveActiveSession(sock?: any): Promise<any | null> {
  const phone = phoneOfSock(sock) || state().activePhone || phoneDigitsOf(state().meId);
  if (!phone) return findFirstBaileysSession().catch(() => null);
  if (activeSessionCache?.phone === phone) return activeSessionCache.session;
  const existing = await findSessionByPhone(phone).catch(() => null);
  if (existing) {
    activeSessionCache = { phone, session: existing };
    return existing;
  }
  // Sesi baru untuk nomor ini: nama unik dari 4 digit terakhir nomor.
  let name = `bot-${phone.slice(-4)}`;
  for (let i = 2; await db.session.findFirst({ where: { name }, select: { id: true } }).catch(() => null); i++) {
    name = `bot-${phone.slice(-4)}-${i}`;
  }
  const created = await db.session.create({
    data: {
      name,
      engine: "BAILEYS",
      bridgeSessionId: "default",
      phoneNumber: phone,
      status: "WORKING",
      // Batas awal hari pairing (bukan detiknya): backlog hari ini yang
      // masuk lewat history-sync setelah pairing tetap tampil.
      pairedAt: todayWib().start,
    },
  }).catch(() => null);
  if (!created) return findFirstBaileysSession().catch(() => null);
  // Salin settingan grup dari sesi nomor pertama (bot awal): jadwal,
  // penerima, prompt, auto-ringkasan per grupJid yang sama.
  const reference = await findFirstBaileysSession().catch(() => null);
  if (reference && reference.id !== created.id) {
    const refGroups = await db.groupConfig.findMany({ where: { sessionId: reference.id } }).catch(() => []);
    for (const g of refGroups) {
      await upsertGroup(created.id, g.groupJid, {
        groupName: g.groupName,
        // Settingan grup tersalin, status terpantau TIDAK ikut: grup
        // baru tampil di Monitoring hanya setelah diaktifkan pengguna
        // di pemilih grup sesi ini.
        isMonitored: false,
        isAutoSummarize: g.isAutoSummarize,
        scheduleCron: g.scheduleCron,
        targetRecipient: g.targetRecipient,
        customPrompt: g.customPrompt,
      }).catch(() => null);
    }
  }
  activeSessionCache = { phone, session: created };
  return created;
}

/** Terapkan nama grup asli dari metadata WhatsApp ke konfigurasi + cache. */
async function applyGroupSubject(jid: string, subject: string, sessionId?: string | null): Promise<void> {
  const name = subject.trim();
  if (!name) return;
  const entry = state().groups.find((g) => g.id === jid);
  if (entry) entry.name = name;
  const sid = sessionId ?? (await resolveActiveSession(state().sock).catch(() => null))?.id;
  if (sid) void upsertGroup(sid, jid, { groupName: name }).catch(() => null);
}

/** Ambil metadata satu grup untuk memastikan namanya asli (bukan JID). */
async function resolveGroupName(sock: any, jid: string, sessionId?: string | null): Promise<void> {
  const meta = await sock.groupMetadata(jid).catch(() => null);
  if (meta?.subject) {
    state().groupMetaCache.set(jid, { meta, at: Date.now() });
    await applyGroupSubject(jid, String(meta.subject), sessionId);
  }
}

/** Semua grup nomor aktif otomatis masuk pemantauan: buat GroupConfig
 *  bila belum ada (nama dari metadata grup bila tersedia). */
async function ensureGroupConfig(sessionId: string, jid: string) {
  const cacheKey = `${sessionId}|${jid}`;
  const cached = groupConfigCache.get(cacheKey);
  if (cached && Date.now() - cached.at < 5 * 60_000) return cached.group;
  const existing = await findGroupBySessionAndJid(sessionId, jid).catch(() => null);
  if (existing) {
    groupConfigCache.set(cacheKey, { group: existing, at: Date.now() });
    return existing;
  }
  const meta = state().groupMetaCache.get(jid)?.meta;
  const name = String(meta?.subject || meta?.name || "").trim() || jid;
  // Temuan otomatis dari pesan: belum "aktif dipantau" sampai pengguna
  // menekan Aktifkan & Pantau — karenanya tidak tampil di Monitoring.
  const created = await upsertGroup(sessionId, jid, { groupName: name, isMonitored: false });
  groupConfigCache.set(cacheKey, { group: created, at: Date.now() });
  // Nama masih JID mentah: cari nama aslinya dari metadata grup di latar.
  if (name === jid && state().sock && isCurrentSock(state().sock)) {
    void resolveGroupName(state().sock, jid, sessionId).catch(() => null);
  }
  return created;
}

async function syncSessionIdentity(sock: any): Promise<void> {
  // Alur latar: QR login -> soket terhubung sebagai nomor tertentu ->
  // sesi milik nomor itulah yang aktif dan dibaca dashboard. Setiap
  // nomor mempunyai Session sendiri; nomor baru dibuatkan sesi baru
  // (settingan grup disalin dari sesi nomor pertama), nomor lama yang
  // login lagi memakai sesinya sendiri. Bila nomor belum terbaca dari
  // soket, pakai sesi pertama seperti sebelumnya.
  const phone = phoneOfSock(sock) || null;
  if (phone) state().activePhone = phone;
  const session = await resolveActiveSession(sock).catch(() => null);
  if (!session) return;
  // pairedAt sesi ini: terisi saat sesi dibuat; sesi warisan yang belum
  // punya diisi sekali agar rekaman sebelum titik ini tidak tercampur.
  const needsPairedAt = Boolean(phone && !session.pairedAt);
  await db.session.update({
    where: { id: session.id },
    data: {
      phoneNumber: phone ?? undefined,
      status: "WORKING",
      bridgeSessionId: "default",
      ...(needsPairedAt ? { pairedAt: todayWib().start } : {}),
    },
  }).catch(() => null);
  // Hanya sesi nomor aktif yang WORKING; semua sesi BAILEYS lain
  // STOPPED (termasuk sisa SCAN_QR_CODE/FAILED lama) agar tidak ada
  // notifikasi maupun pembacaan yang menunjuk ke sesi nomor lain.
  await db.session.updateMany({
    where: { engine: "BAILEYS", id: { not: session.id } },
    data: { status: "STOPPED" },
  }).catch(() => null);
  if (needsPairedAt) void bumpTodayVersion();
}

/** Panen pasangan nomor<->LID peserta via groupMetadata, di latar dan
 *  di-throttle per grup (1 jam) agar refresh grup tidak menunggu
 *  ratusan panggilan metadata — kini semua grup ikut dipanen. */
async function harvestGroupParticipants(sock: any, jids: string[]): Promise<void> {
  const session = await resolveActiveSession(sock).catch(() => null);
  for (const jid of jids) {
    if (!isCurrentSock(sock)) return;
    const last = lastParticipantHarvestAt.get(jid) ?? 0;
    if (Date.now() - last < 60 * 60_000) continue;
    const meta = await sock.groupMetadata(jid).catch(() => null);
    // Throttle hanya bila metadata berhasil diambil — gagal (mis.
    // rate-overlimit) dicoba lagi pada refresh berikutnya.
    if (meta) lastParticipantHarvestAt.set(jid, Date.now());
    // Nama grup otomatis dari metadata WhatsApp: perbarui konfigurasi
    // dan cache daftar grup agar tidak ada nama mentah berupa JID.
    const subject = String(meta?.subject ?? "").trim();
    if (subject) {
      if (session) void upsertGroup(session.id, jid, { groupName: subject }).catch(() => null);
      const entry = state().groups.find((g) => g.id === jid);
      if (entry) entry.name = subject;
    }
    for (const pt of (meta?.participants ?? []) as any[]) {
      const pnJid = String(pt?.phoneNumber ?? (String(pt?.id ?? "").endsWith("@s.whatsapp.net") ? pt.id : ""));
      const lidJid = String(pt?.lid ?? (String(pt?.id ?? "").endsWith("@lid") ? pt.id : ""));
      if (pnJid.endsWith("@s.whatsapp.net")) {
        queueContact({ phoneNumber: pnJid, lidNumber: lidJid || null, pushName: null, source: "group" });
      }
    }
  }
}

// Throttle + dedupe fetch massal grup: WhatsApp membalas rate-overlimit
// bila groupFetchAllParticipating dipanggil tiap request halaman.
// Maksimal satu fetch per 60 detik; panggilan lain memakai cache.
let groupsFetchInFlight: Promise<any[]> | null = null;
let lastGroupsFetchAt = 0;

async function fetchAllGroupsThrottled(sock: any): Promise<any[]> {
  if (groupsFetchInFlight) return groupsFetchInFlight;
  if (Date.now() - lastGroupsFetchAt < 60_000 && state().groups.length > 0) {
    return state().groups.map((g) => ({ id: g.id, subject: g.name, participants: {} }));
  }
  groupsFetchInFlight = (async () => {
    try {
      const all = await sock.groupFetchAllParticipating();
      lastGroupsFetchAt = Date.now();
      return Object.values(all);
    } catch (e) {
      // Percobaan gagal (mis. rate-overlimit) juga menahan retry 60 dtk
      // selama cache grup terakhir masih ada.
      if (state().groups.length > 0) lastGroupsFetchAt = Date.now();
      throw e;
    } finally {
      groupsFetchInFlight = null;
    }
  })();
  return groupsFetchInFlight;
}

async function refreshGroups(sock: any, syncDb = false) {
  try {
    const all = await fetchAllGroupsThrottled(sock);
    const now = Date.now();
    const needsMeta = new Set<string>();
    const groups = Object.values(all).map((g: any) => {
      state().groupMetaCache.set(g.id as string, { meta: g, at: now });
      // Panen pasangan nomor<->LID seluruh peserta ke WaContact agar
      // resolusi pengiriman berikutnya punya kamus persisten (lintas restart).
      for (const p of Object.values(g.participants ?? {}) as any[]) {
        // Grup LID: id = LID, phoneNumber = PN. Grup PN: id = PN, phoneNumber opsional.
        const pnJid = String(p?.phoneNumber ?? (String(p?.id ?? "").endsWith("@s.whatsapp.net") ? p.id : ""));
        const lidJid = String(p?.lid ?? (String(p?.id ?? "").endsWith("@lid") ? p.id : ""));
        if (pnJid.endsWith("@s.whatsapp.net")) {
          queueContact({
            phoneNumber: pnJid,
            lidNumber: lidJid || null,
            pushName: null,
            source: "group",
          });
        } else if (String(p?.id ?? "").endsWith("@lid")) {
          needsMeta.add(g.id as string);
        }
      }
      if (!String(g.subject || g.name || "").trim()) needsMeta.add(g.id as string);
      return {
        id: g.id as string,
        name: (g.subject || g.name || "") as string,
        participants: Object.keys(g.participants ?? {}).length,
      };
    });
    // Hasil kosong sesaat setelah reconnect tidak menimpa cache grup
    // terakhir yang valid (fetch massal kadang menolak saat sync awal).
    if (groups.length > 0 || state().groups.length === 0) {
      state().groups = groups;
    }
    if (syncDb && isCurrentSock(sock)) {
      await syncSessionIdentity(sock).catch((e) =>
        console.warn("[baileys-internal] sinkron identitas sesi gagal:", e instanceof Error ? e.message : e),
      );
      // Semua grup nomor aktif otomatis terpantau: buat/perbarui
      // GroupConfig tiap grup (nama saja; jadwal/penerima yang sudah
      // diatur pengguna tidak ditimpa). Batch 20 agar tidak membanjiri DB.
      const session = await resolveActiveSession(sock).catch(() => null);
      if (session && isCurrentSock(sock)) {
        for (let i = 0; i < groups.length; i += 20) {
          await Promise.all(
            groups.slice(i, i + 20).map(async (g) => {
              const existing = await findGroupBySessionAndJid(session.id, g.id).catch(() => null);
              if (!existing) {
                // Grup live baru: temuan otomatis, belum terpantau.
                return upsertGroup(session.id, g.id, { groupName: g.name || g.id, isMonitored: false }).catch(() => null);
              }
              // Lama: perbarui nama saja bila masih mentah/berubah.
              if (g.name && existing.groupName !== g.name) {
                return upsertGroup(session.id, g.id, { groupName: g.name }).catch(() => null);
              }
              return existing;
            }),
          );
        }
      }
    }
    // Panen metadata hanya untuk grup yang benar-benar perlu (nama
    // kosong / peserta LID tanpa nomor) — menghindari rate-overlimit WA.
    void harvestGroupParticipants(sock, [...needsMeta]);
  } catch (e) {
    console.warn(
      "[baileys-internal] refreshGroups gagal (cache grup dipertahankan):",
      e instanceof Error ? e.message : e,
    );
  }
}

async function storeMessage(msg: any, sock?: any, skipMedia = false): Promise<boolean> {
  // Tolak pesan dari soket yang sudah digantikan / nomor asing: hanya
  // soket aktif milik nomor aktif yang boleh mengisi database.
  if (sock && !isCurrentSock(sock)) return false;
  const key = msg?.key;
  const jid: string | undefined = key?.remoteJid;
  if (!jid || !key?.id || !jid.endsWith("@g.us")) return false;
  const session = await resolveActiveSession(sock);
  if (!session) return false;
  // Semua grup otomatis terbaca: grup baru langsung dibuatkan konfigurasi
  // dan pesannya disimpan, tanpa menunggu diaktifkan manual.
  const group = await ensureGroupConfig(session.id, jid).catch(() => null);
  if (!group) return false;
  const detected = detectMedia(msg.message);
  const unwrapped = unwrapMessageContent(msg.message);
  const content: string =
    unwrapped.conversation ||
    unwrapped.extendedTextMessage?.text ||
    detected.caption ||
    "";

  // Unduh media asli (foto/video/voice note/dokumen) ke storage agar
  // rangkuman memakai isi aslinya, bukan sekadar caption. Untuk
  // history-sync, media LAMPau dilewati (backlog ribuan media lama,
  // sebagian sudah kedaluwarsa, tidak boleh menahan proses saat soket
  // pertama terhubung); media HARI INI tetap diunduh + dianalisis —
  // bundle pula yang membawa media hari ini saat pairing ulang.
  const msgTimeMs = Number(msg.messageTimestamp ?? Date.now() / 1000) * 1000;
  const skipPastMedia = skipMedia && msgTimeMs < todayWib().start.getTime();
  let mediaUrl: string | null = null;
  let aiVisionNote: string | null = null;
  if (!skipPastMedia && detected.type !== "TEXT" && downloadMediaMessage) {
    try {
      // Argumen ke-2 BUKAN jenis media — di Baileys v7 itu format output:
      // 'buffer' mengumpulkan stream jadi Buffer (jenis media diturunkan
      // dari isi pesan di dalam fungsi). Nilai lain (mis. 'image')
      // mengembalikan stream yang selama ini lolos tanpa tersimpan.
      const silentLogger = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {}, trace: () => {}, child: () => silentLogger };
      const buffer: Buffer = await downloadMediaMessage(msg, "buffer", {}, silentLogger);
      if (buffer && buffer.length > 0 && buffer.length <= 20 * 1024 * 1024) {
        const mimeType = detected.mimeType || (detected.type === "IMAGE" ? "image/jpeg" : detected.type === "VIDEO" ? "video/mp4" : detected.type === "AUDIO" ? "audio/ogg" : "application/octet-stream");
        const ext = (mimeType.split("/")[1] || "bin").replace(/[^a-z0-9]/gi, "").slice(0, 8) || "bin";
        const stored = await storeMedia({
          sessionId: session.id,
          fileName: `${msg.key.id}.${ext}`,
          buffer,
          mimeType,
        });
        mediaUrl = stored.url;
        const settings = await getSettings();
        if (settings.enableVision && (settings.geminiApiKey || settings.openRouterApiKey) && ["IMAGE", "AUDIO", "VIDEO", "DOCUMENT"].includes(detected.type)) {
          aiVisionNote = await analyzeMediaWithVision(buffer, mimeType).catch((e) => {
            console.warn("[vision] gagal:", e instanceof Error ? e.message : e);
            return null;
          });
        }
      }
    } catch (e) {
      // Media gagal diunduh (mis. kedaluwarsa di server WA) — teksnya tetap disimpan.
      console.warn(`[baileys-internal] unduh media ${detected.type} gagal:`, e instanceof Error ? e.message : e);
    }
  }

  // Saring stub kosong: pesan terhapus/diedit (protocol) dan album yang
  // captionnya kosong datang sebagai TEXT tanpa isi dan tanpa pengirim di
  // payload history-sync — jangan disimpan sebagai baris placeholder.
  const protocolMessage = (msg.message ?? {}) as Record<string, any>;
  const editedText: string =
    protocolMessage.protocolMessage?.editedMessage?.conversation ||
    protocolMessage.protocolMessage?.editedMessage?.extendedTextMessage?.text ||
    "";
  if (detected.type === "TEXT" && !content.trim() && !detected.caption.trim() && !editedText.trim()) {
    return false;
  }

  const finalContent = editedText.trim() || content.trim() || aiVisionNote || `[media ${detected.type.toLowerCase()} tanpa teks]`;
  // Resolusi pengirim: participant bisa PN (@s.whatsapp.net) atau LID
  // (@lid). Nomor yang disimpan adalah nomor HP (PN) bila bisa
  // dipetakan dari LID, dan namanya mengikuti info kontak untuk nomor
  // itu. JID grup tidak pernah dipakai sebagai pengirim.
  const participantCandidates = [
    key.participant || "",
    key.participantAlt || "",
    (msg as any).participant || "",
    (msg as any).participantPn || "",
  ];
  if (key.fromMe) {
    const selfAuthor = String((msg as any).originalSelfAuthorUserJidString ?? "");
    if (selfAuthor) participantCandidates.push(selfAuthor);
    if (state().meId) participantCandidates.push(state().meId);
    if (state().meLid) participantCandidates.push(state().meLid);
  }
  let pnJid = participantCandidates.find((value) => value.endsWith("@s.whatsapp.net")) ?? "";
  const lidJid = participantCandidates.find((value) => value.endsWith("@lid")) ?? "";
  if (!pnJid && lidJid) {
    const mapped = await state().sock?.signalRepository?.lidMapping
      ?.getPNForLID(lidJid)
      .catch(() => null);
    if (mapped) pnJid = String(mapped);
  }
  const digitsOf = (value: string): string => value.split("@")[0].split(":")[0].replace(/[^0-9]/g, "");
  let senderNumber =
    digitsOf(pnJid) ||
    digitsOf(lidJid) ||
    digitsOf(participantCandidates[0]) ||
    (jid.endsWith("@g.us") ? "" : digitsOf(jid));
  let senderName =
    msg.pushName ||
    contactNameFor(senderNumber) ||
    contactNameFor(digitsOf(lidJid)) ||
    senderNumber ||
    "Anggota grup";

  // Fallback cache lokal persisten (/aiapp): nama belum teresolusi (angka
  // saja / "Anggota grup") dicari di tabel WaContact; LID yang belum punya
  // nomor dipasangkan lewat cache DB lalu metadata grup yang sudah ada.
  const lidDigits = digitsOf(lidJid);
  const isRealName = (v: string): boolean =>
    Boolean(v.trim()) && !/^\d+$/.test(v.trim()) && v !== "Anggota grup";
  if (!isRealName(senderName)) {
    const dbName =
      (senderNumber ? await findContactName(senderNumber).catch(() => "") : "") ||
      (lidDigits ? await findContactName(lidDigits).catch(() => "") : "");
    if (dbName) senderName = dbName;
  }
  if (!pnJid && lidDigits && !isRealName(senderName)) {
    const pair = await findContactPair(lidDigits).catch(() => null);
    if (pair?.phoneNumber) {
      senderNumber = pair.phoneNumber;
      senderName = (await findContactName(pair.phoneNumber).catch(() => "")) || senderName;
    } else {
      const meta = state().groupMetaCache.get(jid)?.meta;
      const member = (meta?.participants ?? []).find(
        (pt: any) => digitsOf(pt?.lid ?? "") === lidDigits,
      );
      const memberPn = member ? digitsOf(member?.id ?? "") : "";
      if (memberPn && memberPn !== lidDigits) {
        senderNumber = memberPn;
        const n = await findContactName(memberPn).catch(() => "");
        if (n) senderName = n;
        queueContact({ phoneNumber: memberPn, lidNumber: lidJid, pushName: null, source: "group" });
      }
    }
  }
  // Panen identitas dari pesan live: nama+nomor tersimpan untuk dipakai
  // saat history-sync nanti (bahkan setelah proses restart).
  if (msg.pushName && pnJid && senderNumber) {
    queueContact({
      phoneNumber: senderNumber,
      lidNumber: lidJid || null,
      pushName: msg.pushName,
      source: "live",
    });
  }
  const saved = await storeMessageRecord({
    sessionId: session.id,
    groupConfigId: group.id,
    groupJid: jid,
    externalId: msg.key.id,
    senderNumber,
    senderName,
    messageType: detected.type,
    content: finalContent,
    mediaUrl,
    aiVisionNote,
    timestamp: new Date((msg.messageTimestamp ?? Math.floor(Date.now() / 1000)) * 1000),
  }).catch(() => null);
  // Jujur terhadap kegagalan DB (mis. PostgreSQL mati): log handler
  // menampilkan tersimpan=false, bukan true semu.
  return saved !== null;
}

async function handleIncoming(sock: any) {
  // Daftar grup selalu sinkron dengan nomor bot yang login: setiap perubahan
  // keanggotaan/metadata grup memicu refresh cache grup dari WhatsApp.
  // groups.upsert memakai syncDb=true agar grup baru langsung terpantau
  // dan pesannya mulai tersimpan.
  const refreshGroupsSoon = () => { if (isCurrentSock(sock)) void refreshGroups(sock); };
  const refreshGroupsAndSync = () => { if (isCurrentSock(sock)) void refreshGroups(sock, true); };
  sock.ev.on("groups.upsert", refreshGroupsAndSync);
  sock.ev.on("groups.update", refreshGroupsSoon);
  sock.ev.on("group-participants.update", refreshGroupsSoon);
  sock.ev.on("contacts.upsert", (contacts: any[]) => {
    if (!isCurrentSock(sock)) return;
    for (const contact of contacts ?? []) rememberContact(contact);
  });
  sock.ev.on("contacts.update", (contacts: any[]) => {
    if (!isCurrentSock(sock)) return;
    for (const contact of contacts ?? []) rememberContact(contact);
  });

  // Paket history-sync dari WhatsApp (datang saat perangkat pertama tertaut
  // atau tersambung ulang): simpan pesan semua grup yang ikut di dalamnya.
  sock.ev.on("messaging-history.set", async ({ messages, contacts }: { messages: any[]; contacts?: any[] }) => {
    if (!isCurrentSock(sock)) return;
    // Kontak ikut di payload history-sync: panen ke WaContact agar nama
    // pengirim backlog bisa di-resolve pada delivery berikutnya.
    for (const contact of contacts ?? []) rememberContact(contact);
    // Beri napas event loop tiap 50 pesan: antrean history-sync awal bisa
    // ribuan pesan — tanpa jeda, request HTTP dashboard ikut tertahan
    // sampai seluruh backlog selesai disimpan. Terbaru dulu agar pesan
    // hari ini (yang ditampilkan dashboard) tersimpan lebih dulu.
    const newestFirst = [...(messages ?? [])].sort(
      (a, b) => Number(b.messageTimestamp ?? 0) - Number(a.messageTimestamp ?? 0),
    );
    let processed = 0;
    for (const msg of newestFirst) {
      await storeMessage(msg, sock, true).catch(() => null);
      if (++processed % 50 === 0) {
        await new Promise((resolve) => setImmediate(resolve));
        if (!isCurrentSock(sock)) return;
      }
    }
  });
  sock.ev.on("messages.upsert", async ({ messages, type }: { messages: any[]; type?: string }) => {
    if (!isCurrentSock(sock)) return;
    for (const msg of messages) {
      const jid: string | undefined = msg?.key?.remoteJid;
      const saved = await storeMessage(msg, sock).catch(() => false);
      if (jid?.endsWith("@g.us")) {
        console.log(`[baileys-internal] pesan grup ${jid} (type=${type ?? "?"}) tersimpan=${saved}`);
      } else if (jid?.endsWith("@s.whatsapp.net") && msg?.key?.id) {
        // Pesan personal = prospek CakraInbox. Teruskan di latar (tidak
        // memblokir ingestion grup); jembatan mati bila env kosong.
        const unwrapped = unwrapMessageContent(msg.message);
        const detected = detectMedia(msg.message);
        const captionText = (unwrapped.conversation || unwrapped.extendedTextMessage?.text || detected.caption || "").trim();
        const KIND: Record<string, { mediaType: "image" | "document" | "audio"; label: string }> = {
          IMAGE: { mediaType: "image", label: "[Gambar]" },
          AUDIO: { mediaType: "audio", label: "[Voice note]" },
          DOCUMENT: { mediaType: "document", label: "[Dokumen]" },
          VIDEO: { mediaType: "document", label: "[Video]" },
        };
        const kindInfo = KIND[detected.type];
        if (captionText || kindInfo) {
          void (async () => {
            let media: { mediaType: "image" | "document" | "audio"; fileName: string; base64: string } | undefined;
            if (kindInfo && downloadMediaMessage) {
              try {
                const silentLogger = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {}, trace: () => {}, child: () => silentLogger };
                const buffer: Buffer = await downloadMediaMessage(msg, "buffer", {}, silentLogger);
                // Payload jembatan dibatasi 8 MB; yang lebih besar hanya
                // diteruskan sebagai label teks (berkas asli tetap di WA).
                if (buffer && buffer.length > 0 && buffer.length <= 8 * 1024 * 1024) {
                  const ext = (detected.mimeType?.split("/")[1] || "bin").replace(/[^a-z0-9]/gi, "").slice(0, 8) || "bin";
                  media = {
                    mediaType: kindInfo.mediaType,
                    fileName: `${msg.key.id}.${ext}`,
                    base64: buffer.toString("base64"),
                  };
                }
              } catch {
                media = undefined;
              }
            }
            await forwardToInbox({
              event: "message",
              externalId: String(msg.key.id),
              phone: jid.split("@")[0].split(":")[0],
              senderName: msg.pushName || "",
              text: captionText || kindInfo?.label || "",
              timestamp: new Date((msg.messageTimestamp ?? Math.floor(Date.now() / 1000)) * 1000).toISOString(),
              fromMe: Boolean(msg.key.fromMe),
              ...(media ? { media } : {}),
            });
          })();
        }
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
  const session = await resolveActiveSession(s.sock).catch(() => null);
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
      const oldest = await findOldestStored(session.id, jid);
      if (!oldest?.externalId) break;
      const before = await countByGroup(session.id, jid);
      const digits = (v: string) => v.replace(/[^0-9]/g, "");
      const senderDigits = digits(oldest.senderNumber ?? "");
      const fromMe = Boolean(
        senderDigits &&
        [s.meId, s.meLid].some((own) => own && digits(own.split("@")[0].split(":")[0]) === senderDigits),
      );
      await s.sock.fetchMessageHistory(count, { remoteJid: jid, fromMe, id: oldest.externalId }, oldest.timestamp.getTime());
      requested++;
      await new Promise((r) => setTimeout(r, 4000));
      const after = await countByGroup(session.id, jid);
      if (after <= before) break;
    }
  } catch (e) {
    console.warn(`[baileys-internal] sync riwayat ${jid} gagal:`, e instanceof Error ? e.message : e);
  }
  return requested;
}

/**
 * Backfill pengirim pesan lama: minta ulang rentang riwayat sebelum
 * pesan tersimpan terbaru, lalu biarkan handler upsert/history yang
 * sudah ada menyimpan ulang — baris dengan pengirim placeholder JID
 * grup dikoreksi oleh storeMessageRecord. Jalankan hanya saat tidak
 * ada proses server lain yang memegang soket yang sama.
 */
export async function backfillGroupSenders(jid: string, count = 500): Promise<number> {
  await ensureBaileysStarted();
  const s = state();
  for (let i = 0; i < 30 && s.status !== "WORKING"; i++) {
    await new Promise((r) => setTimeout(r, 2000));
  }
  if (!s.sock || s.status !== "WORKING") return 0;
  const session = await resolveActiveSession(s.sock).catch(() => null);
  if (!session) return 0;
  const newest = await db.messageLog.findFirst({
    where: { sessionId: session.id, groupJid: jid, externalId: { not: null } },
    orderBy: { timestamp: "desc" },
  });
  if (!newest?.externalId) return 0;
  const digits = (v: string) => v.replace(/[^0-9]/g, "");
  const isFromMe = (senderNumber: string | null | undefined): boolean => {
    const senderDigits = digits(senderNumber ?? "");
    return Boolean(
      senderDigits &&
        [s.meId, s.meLid].some((own) => own && digits(own.split("@")[0].split(":")[0]) === senderDigits),
    );
  };

  // Mundur bertahap: putaran pertama dari pesan terbaru, putaran
  // berikutnya dari pesan ke-`count` sebelum jangkar sebelumnya,
  // sampai awal riwayat tersimpan tercapai (maks 6 putaran).
  let anchor: { externalId: string; timestamp: Date; senderNumber: string | null } = {
    externalId: newest.externalId,
    timestamp: newest.timestamp,
    senderNumber: newest.senderNumber,
  };
  let requested = 0;
  for (let round = 0; round < 6; round++) {
    await s.sock.fetchMessageHistory(
      count,
      { remoteJid: jid, fromMe: isFromMe(anchor.senderNumber), id: anchor.externalId },
      anchor.timestamp.getTime(),
    );
    requested += count;
    await new Promise((r) => setTimeout(r, 30000));
    const next = await db.messageLog.findFirst({
      where: {
        sessionId: session.id,
        groupJid: jid,
        externalId: { not: null },
        timestamp: { lt: anchor.timestamp },
      },
      orderBy: { timestamp: "desc" },
      skip: Math.max(0, count - 1),
    });
    if (!next?.externalId) break;
    anchor = { externalId: next.externalId, timestamp: next.timestamp, senderNumber: next.senderNumber };
  }
  return requested;
}

/** Mulai koneksi Baileys internal bila belum berjalan. Aman dipanggil berulang. */
export async function ensureBaileysStarted(): Promise<void> {
  // Di Vercel/serverless tidak ada proses persisten untuk soket Baileys —
  // engine WA di cloud memakai Fonnte. Jangan coba konek di lingkungan ini.
  if (process.env.VERCEL || process.env.WA_NO_BAILEYS) return;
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
    downloadMediaMessage = mod.downloadMediaMessage ?? mod.default?.downloadMediaMessage ?? null;

    s.status = "STARTING";
    // Pembersihan kredensial pasca-logout harus selesai dulu (async di
    // latar) agar sesi baru tidak tertimpa penghapusan yang berjalan.
    if (s.authClearPromise) {
      await s.authClearPromise.catch(() => null);
      s.authClearPromise = null;
    }
    const authDir = baileysAuthDir();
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

    const sock = makeWASocket({
      auth: authState,
      version,
      printQRInTerminal: false,
      // Profil Chrome bawaan membatasi riwayat awal yang dikembalikan
      // WhatsApp; preset macOS Desktop + syncFullHistory memberi riwayat
      // yang jauh lebih lengkap pada pairing/sync awal (startup lebih lama).
      browser: mod.Browsers?.macOS?.("Desktop"),
      // Saat pairing/pertama terhubung, minta WhatsApp mengirim riwayat
      // (messaging-history.set) dan impor otomatis bundle riwayat grup yang
      // dibagikan ke akun ini — pesan lama ikut tersimpan bila grup terpantau.
      syncFullHistory: true,
      autoImportGroupHistory: true,
      // Jangan rebut notifikasi HP pemilik: socket tidak menandai online.
      markOnlineOnConnect: false,
      // Lewati broadcast/newsletter yang tidak relevan dengan pemantauan grup.
      shouldIgnoreJid: (jid: string) =>
        Boolean(mod.isJidBroadcast?.(jid) || mod.isJidNewsletter?.(jid) || mod.default?.isJidBroadcast?.(jid) || mod.default?.isJidNewsletter?.(jid)),
      // Cache metadata grup 5 menit — menghindari query jaringan tiap pesan grup.
      cachedGroupMetadata: async (jid: string) => {
        const cached = s.groupMetaCache.get(jid);
        return cached && Date.now() - cached.at < 5 * 60_000 ? cached.meta : undefined;
      },
    });
    s.sock = sock;
    const mySeq = ++s.socketSeq;
    s.status = "STARTING";

    sock.ev.on("creds.update", saveCreds);
    sock.ev.on("connection.update", async (update: any) => {
      const { connection, lastDisconnect, qr } = update;
      if (qr) {
        s.status = "SCAN_QR_CODE";
        s.qrDataUrl = await QRCode.toDataURL(qr, { margin: 1 }).catch(() => null);
      }
      if (connection === "open") {
        if (s.sock !== sock || s.socketSeq !== mySeq) return; // soket sudah digantikan
        const phone = phoneOfSock(sock);
        // Kredensial nomor LAIN membuka soket padahal nomor aktif lain
        // sudah terikat: tolak soket asing ini, buang kredensialnya,
        // lepas ikatan, dan kembali ke QR — nomor mana pun yang scan
        // berikutnya menjadi pemilik soket baru.
        if (s.activePhone && phone && phone !== s.activePhone) {
          console.warn(
            `[baileys-internal] soket asing ditolak: nomor aktif ${s.activePhone}, soket ini ${phone}`,
          );
          s.activePhone = null;
          s.sock = null;
          s.meId = null;
          s.meLid = null;
          s.status = "STARTING";
          s.qrDataUrl = null;
          s.lastStartAt = 0;
          try { sock.end?.(undefined); } catch { /* abaikan */ }
          s.authClearPromise = clearAuthDir(authDir).catch(() => null);
          void s.authClearPromise.then(() => {
            if (s.authClearPromise) s.authClearPromise = null;
            setTimeout(() => { void ensureBaileysStarted(); }, 1000);
          });
          return;
        }
        s.failCount = 0;
        s.status = "WORKING";
        s.qrDataUrl = null;
        s.meId = sock.user?.id ?? null;
        s.meLid = sock.user?.lid ?? null;
        if (phone) s.activePhone = phone;
        void refreshGroups(sock, true);
      }
      if (connection === "close") {
        if (s.socketSeq !== mySeq) return; // tutup dari soket lama yang sudah digantikan
        const code = (lastDisconnect?.error as any)?.output?.statusCode;
        const loggedOut = code === DisconnectReason?.loggedOut;
        console.warn(
          `[baileys-internal] koneksi tutup: code=${code ?? "-"} loggedOut=${loggedOut} failCount=${s.failCount} err=${(lastDisconnect?.error as any)?.message ?? "-"}`,
        );
        s.sock = null;
        s.meId = null;
        if (s.intentionalStop) {
          s.status = "STOPPED";
        } else if (loggedOut) {
          // 401: WhatsApp mengeluarkan perangkat ini (sesi lama invalid).
          // Kredensial lama harus dibuang agar Baileys masuk pairing dan
          // memancarkan QR baru — tanpa ini loop 401 selamanya.
          // Ikatan nomor dilepas: scan berikutnya nomor mana pun sah.
          s.activePhone = null;
          s.status = "STARTING";
          s.qrDataUrl = null;
          s.lastStartAt = 0;
          try {
            for (const f of fs.readdirSync(authDir)) fs.rmSync(path.join(authDir, f), { force: true });
            console.warn("[baileys-internal] auth lama dibersihkan, pairing ulang (QR baru)");
          } catch (e) {
            console.warn("[baileys-internal] gagal bersih auth:", e instanceof Error ? e.message : e);
          }
          setTimeout(() => { void ensureBaileysStarted(); }, 3000);
        } else if (code === 515) {
          // Restart required tepat setelah pairing sukses (pola normal
          // Baileys): soket pairing ditutup WA dan kredensial baru
          // menuntut koneksi baru — restart cepat tanpa backoff agar
          // sesi langsung online, bukan dianggap gagal.
          s.failCount = 0;
          s.lastStartAt = 0;
          s.status = "STARTING";
          s.qrDataUrl = null;
          setTimeout(() => { void ensureBaileysStarted(); }, 1000);
        } else if (code === 408) {
          // QR refs habis: pola normal tepat setelah pairing sukses
          // (socket pairing ditutup WA lalu wajib reconnect dengan
          // kredensial baru). Jangan kena backoff kegagalan — restart
          // cepat agar dashboard langsung terbuka setelah scan.
          s.failCount = 0;
          s.lastStartAt = 0;
          s.status = "STARTING";
          setTimeout(() => { void ensureBaileysStarted(); }, 1000);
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
  // Kunci pembuatan soket baru sejak awal logout: tanpa ini, polling
  // /api/status bisa membuka soket kedua dengan kredensial lama saat
  // unlink masih berjalan — dua soket berebut satu sesi dan WhatsApp
  // menendangnya sebagai conflict/device_removed tak lama setelah scan.
  s.starting = true;
  s.intentionalStop = true;
  s.status = "STOPPED";
  s.qrDataUrl = null;
  s.meId = null;
  // Lepas ikatan nomor: soket pairing berikutnya bebas dipakai nomor
  // mana pun yang di-scan; nomor lama tidak lagi bisa memakai soketnya.
  s.activePhone = null;
  const sock = s.sock;
  s.sock = null;
  // Satu urutan berurutan yang ditunggu ensureBaileysStarted: unlink di
  // WhatsApp dulu, BARU buang kredensial lama dari disk. Berjalan di
  // LATAR: endpoint logout langsung menjawab (tombol terasa instan);
  // ensureBaileysStarted tetap menunggu promise ini sebelum memakai
  // authDir, jadi ordering tidak berubah.
  s.authClearPromise = (async () => {
    try {
      // Timeout 5 dtk agar unlink tidak menggantung bila WA tidak merespons.
      await Promise.race([
        sock?.logout?.() ?? Promise.resolve(),
        new Promise((resolve) => setTimeout(resolve, 5000)),
      ]);
    } catch { /* abaikan */ }
    await clearAuthDir(baileysAuthDir()).catch(() => null);
  })();
  void s.authClearPromise
    .catch(() => null)
    .finally(() => {
      s.authClearPromise = null;
      s.starting = false;
      // Restart pairing tidak kena backoff percobaan lama: QR baru
      // tersedia untuk nomor mana pun yang akan dipindai berikutnya.
      s.lastStartAt = 0;
      s.failCount = 0;
      void ensureBaileysStarted();
    });
}

/**
 * Peta JID -> nama grup yang HIDUP di soket nomor aktif sekarang, atau
 * null bila soket belum terhubung. Dipakai daftar grup dashboard agar
 * hanya grup nomor aktif yang tampil (konfigurasi nomor sebelumnya
 * yang sudah tidak diikuti tidak ikut tercampur), dengan nama asli
 * dari WhatsApp — bukan JID mentah.
 */
export async function getLiveGroupNameMap(): Promise<Map<string, string> | null> {
  const s = state();
  if (s.status !== "WORKING" || !s.sock) return null;
  const groups = await getInternalGroups().catch(() => []);
  if (!groups.length) return null;
  return new Map(groups.map((g) => [g.id, g.name || g.id]));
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
