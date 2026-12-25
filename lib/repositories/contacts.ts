import { db } from "@/lib/db";

/**
 * Cache identitas lokal (/aiapp): nomor HP <-> LID + pushName, dipanen dari
 * pesan live, event contacts Baileys, dan metadata grup. Persisten di
 * PostgreSQL agar resolusi pengirim tetap jalan setelah restart proses.
 */

export function contactDigits(jid: string): string {
  return jid.split("@")[0].split(":")[0].replace(/[^0-9]/g, "");
}

export async function upsertContact(params: {
  phoneNumber: string;
  lidNumber?: string | null;
  pushName?: string | null;
  source: string;
}): Promise<void> {
  const phoneNumber = contactDigits(params.phoneNumber);
  if (!phoneNumber) return;
  const lidNumber = params.lidNumber ? contactDigits(params.lidNumber) || null : null;
  const pushName = (params.pushName ?? "").trim();
  await db.waContact
    .upsert({
      where: { phoneNumber },
      create: { phoneNumber, lidNumber, pushName, source: params.source },
      update: {
        ...(lidNumber ? { lidNumber } : {}),
        ...(pushName ? { pushName, source: params.source } : {}),
      },
    })
    .catch(() => null);
}

/**
 * Antrean upsert kontak satu-per-satu: panen peserta dari semua grup
 * bisa ribuan panggilan void sekaligus dan berebut seluruh pool
 * koneksi Postgres — dashboard ikut menunggu. Lewat antrean ini kontak
 * hanya memakai satu koneksi; sisa pool bebas untuk request lain.
 */
let contactQueue: Promise<unknown> = Promise.resolve();

export function queueContact(params: Parameters<typeof upsertContact>[0]): void {
  contactQueue = contactQueue.then(() => upsertContact(params)).catch(() => null);
}

/** Cari nama kontak dari nomor HP (digit) atau LID (digit). */
export async function findContactName(digits: string): Promise<string> {
  const d = contactDigits(digits);
  if (!d) return "";
  const byPhone = await db.waContact
    .findUnique({ where: { phoneNumber: d }, select: { pushName: true } })
    .catch(() => null);
  if (byPhone?.pushName) return byPhone.pushName;
  const byLid = await db.waContact
    .findFirst({ where: { lidNumber: d }, select: { pushName: true } })
    .catch(() => null);
  return byLid?.pushName ?? "";
}

/** Pasangan nomor dari LID (atau sebaliknya) berdasarkan cache. */
export async function findContactPair(digits: string): Promise<{ phoneNumber: string; lidNumber: string | null } | null> {
  const d = contactDigits(digits);
  if (!d) return null;
  const byPhone = await db.waContact
    .findUnique({ where: { phoneNumber: d }, select: { phoneNumber: true, lidNumber: true } })
    .catch(() => null);
  if (byPhone) return byPhone;
  const byLid = await db.waContact
    .findFirst({ where: { lidNumber: d }, select: { phoneNumber: true, lidNumber: true } })
    .catch(() => null);
  return byLid ?? null;
}

/**
 * Peta digit -> nama dari semua sumber lokal: WaContact bernama dan
 * nama paling sering per senderNumber di MessageLog. Dipakai untuk
 * menampilkan nama di atas nomor pada laporan lama & konteks chatbot.
 */
export async function buildSenderNameMap(): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const contacts = await db.waContact
    .findMany({ where: { pushName: { not: "" } }, select: { phoneNumber: true, lidNumber: true, pushName: true } })
    .catch(() => []);
  for (const c of contacts) {
    if (c.pushName) {
      map.set(c.phoneNumber, c.pushName);
      if (c.lidNumber) map.set(c.lidNumber, c.pushName);
    }
  }
  const rows = await db.$queryRawUnsafe<Array<{ num: string; name: string; n: bigint }>>(
    `SELECT "senderNumber" AS num, "senderName" AS name, count(*)::bigint AS n
     FROM "MessageLog"
     WHERE "senderNumber" <> '' AND "senderName" <> '' AND "senderName" !~ '^[0-9]+$' AND "senderName" <> 'Anggota grup'
     GROUP BY 1, 2 ORDER BY "senderNumber", n DESC`,
  ).catch(() => []);
  const seen = new Set<string>();
  for (const r of rows) {
    if (!seen.has(r.num)) {
      map.set(r.num, r.name);
      seen.add(r.num);
    }
  }
  return map;
}

export function resolveSenderDisplay(name: string, number: string, map: Map<string, string>): string {
  if (!/^\d+$/.test(name.trim())) return name;
  return map.get(name.trim()) ?? map.get(number.trim()) ?? name;
}
