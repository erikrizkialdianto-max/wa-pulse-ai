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
