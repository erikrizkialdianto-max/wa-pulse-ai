import { db } from "@/lib/db";
import type { Prisma } from "@prisma/client";

/**
 * Repository sesi — satu-satunya tempat query Session menyentuh Prisma.
 * Route/service memanggil fungsi di sini, bukan db.session langsung.
 */
export function listSessions() {
  return db.session.findMany({
    orderBy: { createdAt: "asc" },
    include: { _count: { select: { messages: true, groupConfigs: true } } },
  });
}

export function findSessionById(id: string) {
  return db.session.findUnique({ where: { id } });
}

export function findFirstBaileysSession() {
  return db.session.findFirst({
    where: { engine: "BAILEYS" },
    orderBy: { createdAt: "asc" },
  });
}

/** Sesi milik satu nomor bot tertentu (isolasi per nomor). */
export function findSessionByPhone(phoneNumber: string) {
  return db.session.findFirst({
    where: { engine: "BAILEYS", phoneNumber },
    orderBy: { createdAt: "asc" },
  });
}

/**
 * Sesi BAILEYS yang sedang aktif: yang berstatus WORKING, terbaru
 * diperbarui bila ada sisa WORKING lama. Null bila tidak ada yang aktif.
 */
export function getActiveBaileysSession() {
  return db.session.findFirst({
    where: { engine: "BAILEYS", status: "WORKING" },
    orderBy: { updatedAt: "desc" },
  });
}

/** Awal pairing nomor bot aktif (null bila belum tercatat / nomor sama sejak sebelum kolom ada). */
export async function getBaileysPairedAt(): Promise<Date | null> {
  const active = await getActiveBaileysSession()
    .then((s) => s?.pairedAt ?? null)
    .catch(() => null);
  if (active) return active;
  const s = await db.session
    .findFirst({
      where: { engine: "BAILEYS" },
      orderBy: { createdAt: "asc" },
      select: { pairedAt: true },
    })
    .catch(() => null);
  return s?.pairedAt ?? null;
}

export function createSession(data: Prisma.SessionCreateInput) {
  return db.session.create({ data });
}

export function updateSession(id: string, data: Prisma.SessionUpdateInput) {
  return db.session.update({ where: { id }, data });
}

export function updateSessionsByBridgeId(
  bridgeSessionIds: string[],
  data: Prisma.SessionUpdateManyMutationInput,
) {
  return db.session.updateMany({
    where: { bridgeSessionId: { in: bridgeSessionIds } },
    data,
  });
}

export function deleteSession(id: string) {
  return db.session.delete({ where: { id } });
}
