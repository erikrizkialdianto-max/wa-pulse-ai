import { sha256Hex } from "@/lib/ai-meta";
import { db } from "@/lib/db";
import { bumpTodayVersion } from "@/lib/redis";
import { todayWib } from "@/lib/today";

/** Repository pesan (MessageLog). */
export function listUnsummarized(sessionId: string, groupJid: string, take = 500) {
  return db.messageLog.findMany({
    where: { sessionId, groupJid, isSummarized: false },
    orderBy: { timestamp: "asc" },
    take,
  });
}

export function listByPeriod(
  sessionId: string,
  groupJid: string,
  from: Date,
  to: Date,
  opts?: { take?: number; latestFirst?: boolean },
) {
  return db.messageLog.findMany({
    where: { sessionId, groupJid, timestamp: { gte: from, lte: to } },
    orderBy: { timestamp: opts?.latestFirst ? "desc" : "asc" },
    take: opts?.take ?? 500,
  });
}

export function listRecentMessages(take = 40, groupJid?: string) {
  return db.messageLog.findMany({
    where: groupJid ? { groupJid } : undefined,
    orderBy: { timestamp: "desc" },
    take,
    include: { groupConfig: { select: { groupName: true } } },
  });
}

export function findOldestStored(sessionId: string, groupJid: string) {
  return db.messageLog.findFirst({
    where: { sessionId, groupJid, externalId: { not: null } },
    orderBy: { timestamp: "asc" },
  });
}

export function countByGroup(sessionId: string, groupJid: string) {
  return db.messageLog.count({ where: { sessionId, groupJid } });
}

export function markSummarized(ids: string[]) {
  return db.messageLog.updateMany({
    where: { id: { in: ids } },
    data: { isSummarized: true },
  });
}

/** Retensi: hapus log pesan mentah yang sudah dirangkum melewati batas umur. Laporan (SummaryReport) tidak ikut terhapus. */
export function deleteSummarizedOlderThan(cutoff: Date) {
  return db.messageLog.deleteMany({
    where: { isSummarized: true, timestamp: { lt: cutoff } },
  });
}

/** Tandai pesan penting untuk feed dashboard: indikasi jual-beli/harga/kontak. */
export function detectImportantMessage(content: string): boolean {
  return /(dijual|harga|nego|juta|\brp\s?\d|\bjt\b|telp|hubungi|wa\s?0\d|08\d{8,})/i.test(content);
}

export async function storeMessage(data: {
  sessionId: string;
  groupConfigId: string;
  groupJid: string;
  externalId: string;
  senderNumber: string;
  senderName: string;
  messageType: "TEXT" | "IMAGE" | "VIDEO" | "AUDIO" | "DOCUMENT";
  content: string;
  mediaUrl?: string | null;
  aiVisionNote?: string | null;
  timestamp: Date;
}) {
  // Re-delivery/fetch ulang membawa identitas pengirim yang lebih baik
  // (participantAlt/pushName) untuk baris lama yang pengirimnya masih
  // berupa JID grup — koreksi kolom pengirimnya, isi lain tidak diubah.
  const isGroupJidSender = (value: string): boolean => /^\d+-\d+$/.test(value.trim());
  const isNumericSender = (value: string | null | undefined): boolean => /^\d+$/.test((value ?? "").trim());
  if (data.externalId) {
    const existing = await db.messageLog
      .findUnique({
        where: { sessionId_externalId: { sessionId: data.sessionId, externalId: data.externalId } },
        select: { id: true, senderName: true, senderNumber: true },
      })
      .catch(() => null);
    if (
      existing &&
      (isGroupJidSender(existing.senderName ?? "") || isNumericSender(existing.senderName)) &&
      !isGroupJidSender(data.senderName) &&
      (data.senderName !== existing.senderName || data.senderNumber !== existing.senderNumber)
    ) {
      await db.messageLog
        .update({
          where: { id: existing.id },
          data: { senderName: data.senderName, senderNumber: data.senderNumber },
        })
        .catch(() => null);
    }
  }

  const saved = await db.messageLog.upsert({
    where: { sessionId_externalId: { sessionId: data.sessionId, externalId: data.externalId } },
    create: { ...data, contentHash: sha256Hex(data.content), isImportant: detectImportantMessage(data.content) },
    // Pesan yang sama terkirim ulang (mis. bundle history berikutnya):
    // lengkapi media/catatan AI yang sebelumnya kosong, jangan timpa isi lain.
    update: {
      ...(data.mediaUrl ? { mediaUrl: data.mediaUrl } : {}),
      ...(data.aiVisionNote ? { aiVisionNote: data.aiVisionNote, content: data.content } : {}),
    },
  });
  if (data.timestamp >= todayWib().start) await bumpTodayVersion();
  return saved;
}

/**
 * Agregat terhitung dari database untuk konteks chatbot (/aiapp):
 * angka-angka ini dihitung query, bukan oleh model.
 */
export async function getChatAggregates(groupJid?: string) {
  const where = groupJid ? { groupJid } : {};
  const [totalMessages, topSenderGroups, reportCount] = await Promise.all([
    db.messageLog.count({ where }),
    db.messageLog.groupBy({
      by: ["senderName"],
      where,
      _count: { _all: true },
      orderBy: { _count: { senderName: "desc" } },
      take: 5,
    }),
    db.summaryReport.count({ where: groupJid ? { group: { groupJid } } : {} }),
  ]);
  return {
    totalMessages,
    totalReports: reportCount,
    topSenders: topSenderGroups.map((g) => ({ name: g.senderName, count: g._count._all })),
  };
}

/** Cari pesan yang cocok kata kunci (isi/catatan vision) untuk konteks chatbot. */
export function searchMessagesByTerms(terms: string[], groupJid?: string, take = 30) {
  if (!terms.length) return Promise.resolve([]);
  return db.messageLog.findMany({
    where: {
      ...(groupJid ? { groupJid } : {}),
      OR: terms.flatMap((term) => [
        { content: { contains: term, mode: "insensitive" } },
        { aiVisionNote: { contains: term, mode: "insensitive" } },
      ]),
    },
    orderBy: { timestamp: "desc" },
    take,
    include: { groupConfig: { select: { groupName: true } } },
  });
}
