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

/** Awal pairing nomor bot aktif (null bila belum tercatat / nomor sama sejak sebelum kolom ada). */
export async function getBaileysPairedAt(): Promise<Date | null> {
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
