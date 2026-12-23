import { sha256Hex } from "@/lib/ai-meta";
import { db } from "@/lib/db";
import { displaySenderName } from "@/lib/message-grouping";
import type { SummaryRow } from "@/lib/ai";

/**
 * Pengindeksan lokal untuk retrieval (/aiapp hybrid): pesan dan bagian
 * laporan diubah menjadi AiChunk. Idempoten per sumber (unique
 * sourceType+sourceId), konten di-hash agar perubahan terdeteksi.
 */

export function normalizeSearchText(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

interface MessageLike {
  id: string;
  groupConfigId?: string | null;
  groupJid: string;
  senderName: string;
  senderNumber: string;
  content: string;
  aiVisionNote?: string | null;
  timestamp: Date;
}

export async function indexMessageRecord(m: MessageLike): Promise<void> {
  const text = [m.content, m.aiVisionNote ?? ""].filter(Boolean).join("\n").trim();
  if (!text) return;
  const contentHash = sha256Hex(text);
  await db.aiChunk.upsert({
    where: { sourceType_sourceId: { sourceType: "message", sourceId: m.id } },
    create: {
      sourceType: "message",
      sourceId: m.id,
      groupId: m.groupConfigId ?? null,
      groupJid: m.groupJid,
      senderLabel: displaySenderName(m.senderName, m.senderNumber),
      timestamp: m.timestamp,
      text,
      searchText: normalizeSearchText(`${displaySenderName(m.senderName, m.senderNumber)} ${text}`),
      contentHash,
    },
    update: {
      senderLabel: displaySenderName(m.senderName, m.senderNumber),
      text,
      searchText: normalizeSearchText(`${displaySenderName(m.senderName, m.senderNumber)} ${text}`),
      contentHash,
    },
  });
}

export async function indexReportSections(params: {
  reportId: string;
  groupId: string;
  groupJid: string;
  groupName: string;
  rows: SummaryRow[];
  periodEnd: Date;
}): Promise<number> {
  const clusters = new Map<string, { label: string; rows: SummaryRow[] }>();
  for (const r of params.rows) {
    const key = (r.penjual ?? "").trim().toLowerCase() || "tidak diketahui";
    const cluster = clusters.get(key) ?? { label: r.penjual?.trim() || "Tidak diketahui", rows: [] };
    cluster.rows.push(r);
    clusters.set(key, cluster);
  }
  let count = 0;
  for (const [key, cluster] of clusters) {
    const text = cluster.rows
      .map((r) => `${r.waktu} ${r.item} — ${r.spesifikasi} | harga ${r.harga} | media ${r.media}`)
      .join("\n");
    const fullText = `Ringkasan ${params.groupName} — ${cluster.label}:\n${text}`;
    const contentHash = sha256Hex(fullText);
    await db.aiChunk.upsert({
      where: {
        sourceType_sourceId: {
          sourceType: "report_section",
          sourceId: `${params.reportId}:${key}`,
        },
      },
      create: {
        sourceType: "report_section",
        sourceId: `${params.reportId}:${key}`,
        reportId: params.reportId,
        groupId: params.groupId,
        groupJid: params.groupJid,
        senderLabel: cluster.label,
        timestamp: params.periodEnd,
        text: fullText,
        searchText: normalizeSearchText(fullText),
        contentHash,
      },
      update: { text: fullText, searchText: normalizeSearchText(fullText), contentHash },
    });
    count++;
  }
  return count;
}

/** Bangun ulang indeks dari semua pesan terpantau + laporan yang ada. */
export async function rebuildIndex(): Promise<{ messages: number; sections: number }> {
  const messages = await db.messageLog.findMany({
    where: { groupConfigId: { not: null } },
    orderBy: { timestamp: "asc" },
  });
  for (const m of messages) {
    await indexMessageRecord(m).catch(() => null);
  }

  const reports = await db.summaryReport.findMany({
    include: { group: { select: { groupJid: true, groupName: true } } },
    orderBy: { createdAt: "asc" },
  });
  let sections = 0;
  for (const r of reports) {
    const rows = (r.structuredData ?? []) as unknown as SummaryRow[];
    if (!Array.isArray(rows) || !rows.length) continue;
    sections += await indexReportSections({
      reportId: r.id,
      groupId: r.groupId,
      groupJid: r.group.groupJid,
      groupName: r.group.groupName,
      rows,
      periodEnd: r.periodEnd,
    }).catch(() => 0);
  }
  return { messages: messages.length, sections };
}
