import { db } from "@/lib/db";
import type { Prisma } from "@prisma/client";

/** Repository laporan rangkuman (SummaryReport) termasuk audit pengiriman. */
export function createReport(data: Prisma.SummaryReportCreateInput) {
  return db.summaryReport.create({ data });
}

export function setReportConclusion(id: string, conclusion: string) {
  return db.summaryReport.update({ where: { id }, data: { conclusion } });
}

export function markReportSent(id: string, destination: string, sentAt: Date) {
  return db.summaryReport.update({
    where: { id },
    data: { sentToWa: true, destination, sentAt },
  });
}

export interface ReportListFilter {
  groupId?: string;
  q?: string;
  from?: Date;
  to?: Date;
}

export function listReports(filter: ReportListFilter = {}, take = 50) {
  const where: Prisma.SummaryReportWhereInput = {};
  if (filter.groupId) where.groupId = filter.groupId;
  if (filter.from || filter.to) {
    where.createdAt = {
      ...(filter.from ? { gte: filter.from } : {}),
      ...(filter.to ? { lte: filter.to } : {}),
    };
  }
  if (filter.q) {
    where.OR = [
      { markdownSummary: { contains: filter.q, mode: "insensitive" } },
      { group: { groupName: { contains: filter.q, mode: "insensitive" } } },
    ];
  }
  return db.summaryReport.findMany({
    where,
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
