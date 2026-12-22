import { db } from "@/lib/db";
import type { Prisma } from "@prisma/client";

/** Repository laporan rangkuman (SummaryReport) termasuk audit pengiriman. */
export function createReport(data: Prisma.SummaryReportCreateInput) {
  return db.summaryReport.create({ data });
}

export function markReportSent(id: string, destination: string, sentAt: Date) {
  return db.summaryReport.update({
    where: { id },
    data: { sentToWa: true, destination, sentAt },
  });
}

export function listReports(groupId?: string, take = 20) {
  return db.summaryReport.findMany({
    where: groupId ? { groupId } : undefined,
    orderBy: { createdAt: "desc" },
    take,
    include: { group: { select: { groupName: true, groupJid: true } } },
  });
}

export function findReportWithGroup(id: string) {
  return db.summaryReport.findUnique({
    where: { id },
    include: { group: { include: { session: true } } },
  });
}
