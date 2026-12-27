import { db } from "@/lib/db";
import type { Prisma } from "@prisma/client";

/** Repository grup terpantau (GroupConfig). */
export function listGroupsWithSession() {
  return db.groupConfig.findMany({
    orderBy: { groupName: "asc" },
    include: {
      session: { select: { id: true, name: true, engine: true, status: true } },
      _count: { select: { messages: true, reports: true } },
    },
  });
}

export function listGroupsBySession(sessionId: string) {
  return db.groupConfig.findMany({
    where: { sessionId },
    orderBy: { groupName: "asc" },
    include: { _count: { select: { messages: true, reports: true } } },
  });
}

export function findGroupWithSession(id: string) {
  return db.groupConfig.findUnique({
    where: { id },
    include: { session: true },
  });
}

export function findGroupBySessionAndJid(sessionId: string, groupJid: string) {
  return db.groupConfig.findUnique({
    where: { sessionId_groupJid: { sessionId, groupJid } },
  });
}

export function upsertGroup(
  sessionId: string,
  groupJid: string,
  fields: { groupName: string; isMonitored?: boolean; isAutoSummarize?: boolean; scheduleCron?: string; targetRecipient?: string | null; customPrompt?: string | null },
) {
  return db.groupConfig.upsert({
    where: { sessionId_groupJid: { sessionId, groupJid } },
    update: fields,
    create: { sessionId, groupJid, ...fields },
  });
}

export function updateGroup(id: string, data: Prisma.GroupConfigUpdateInput) {
  return db.groupConfig.update({ where: { id }, data });
}

export function deleteGroup(id: string) {
  return db.groupConfig.delete({ where: { id } });
}

export function listAutoSummarizeGroups() {
  return db.groupConfig.findMany({
    where: { isAutoSummarize: true },
    include: { session: true },
  });
}
