import { db } from "@/lib/db";

/** Repository pesan (MessageLog). */
export function listUnsummarized(sessionId: string, groupJid: string, take = 500) {
  return db.messageLog.findMany({
    where: { sessionId, groupJid, isSummarized: false },
    orderBy: { timestamp: "asc" },
    take,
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

export function storeMessage(data: {
  sessionId: string;
  groupConfigId: string;
  groupJid: string;
  externalId: string;
  senderNumber: string;
  senderName: string;
  messageType: "TEXT" | "IMAGE" | "VIDEO" | "AUDIO" | "DOCUMENT";
  content: string;
  timestamp: Date;
}) {
  return db.messageLog.upsert({
    where: { sessionId_externalId: { sessionId: data.sessionId, externalId: data.externalId } },
    create: data,
    update: {},
  });
}
