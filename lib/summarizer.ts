import type { SummaryRow } from "@/lib/ai";
import { summarizeStructured } from "@/lib/ai";
import { estimateTokens, mergeConsecutiveMessages } from "@/lib/message-grouping";
import { findGroupWithSession, updateGroup } from "@/lib/repositories/groups";
import { listUnsummarized, markSummarized } from "@/lib/repositories/messages";
import { createReport, markReportSent } from "@/lib/repositories/reports";
import { normalizeRecipient } from "@/lib/phone";
import { getSettings } from "@/lib/settings";
import { sendViaSession } from "@/lib/whatsapp/send";

export function rowsToMarkdown(rows: SummaryRow[], groupName: string, fallbackMessages?: { timestamp: Date; senderName: string; content: string }[]): string {
  if (!rows.length) {
    const lines = (fallbackMessages ?? []).map(
      (m) => `- ${m.timestamp.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })} *${m.senderName}*: ${m.content.slice(0, 200)}`,
    );
    return `🛵 *Ringkasan ${groupName}*\n\nTidak ada unit/harga jual-beli terstruktur kali ini. Isi pesan yang diperoleh:\n${lines.join("\n") || "- (tidak ada pesan)"}`;
  }
  const body = rows
    .map((r) => `| ${r.waktu} | ${r.penjual} | ${r.item} — ${r.spesifikasi} | ${r.harga} | ${r.media} |`)
    .join("\n");
  return `🛵 *Ringkasan ${groupName}*\n\n| Waktu | Penjual | Unit & Spesifikasi | Harga | Media |\n|---|---|---|---|---|\n${body}`;
}

/**
 * Tujuan pengiriman laporan (fungsi murni, teruji unit test):
 * targetRecipient grup bila diisi, else nomor login QR sesi, else JID grup asal.
 */
export function resolveReportDestination(
  targetRecipient: string | null | undefined,
  sessionPhoneNumber: string | null | undefined,
  groupJid: string,
): string {
  return normalizeRecipient(targetRecipient) || sessionPhoneNumber || groupJid;
}

/**
 * Rangkum pesan yang belum dirangkum pada satu grup dan simpan laporan.
 * Default: langsung kirim ke WA (dipakai scheduler otomatis). Panggilan
 * manual dari dashboard mengirim { send: false } sehingga hasilnya
 * tersimpan sebagai analisa/pratinjau dulu — pengiriman terjadi lewat
 * tombol "Kirim ke WA" (POST /api/reports/:id/resend) setelah diperiksa.
 */
export async function summarizeGroup(groupConfigId: string, opts?: { send?: boolean }) {
  const group = await findGroupWithSession(groupConfigId);
  if (!group) throw new Error("Grup tidak ditemukan.");

  const messages = await listUnsummarized(group.sessionId, group.groupJid, 500);
  if (!messages.length) throw new Error("Tidak ada pesan baru yang belum dirangkum pada grup ini.");

  const settings = await getSettings();
  const systemPrompt =
    group.customPrompt || settings.defaultSystemPrompt || "Kelompokkan pesan jual-beli menjadi tabel ringkas.";
  const rows = await summarizeStructured({
    messages: mergeConsecutiveMessages(messages),
    systemPrompt,
    groupName: group.groupName,
  });

  const periodStart = messages[0].timestamp;
  const periodEnd = messages[messages.length - 1].timestamp;
  const markdown = rowsToMarkdown(rows, group.groupName, messages);

  const destination = resolveReportDestination(group.targetRecipient, group.session.phoneNumber, group.groupJid);

  const report = await createReport({
    group: { connect: { id: group.id } },
    periodStart,
    periodEnd,
    structuredData: rows as never,
    markdownSummary: markdown,
    sentToWa: false,
    destination,
    messageCount: messages.length,
    estimatedTokens: estimateTokens(messages),
  });

  await markSummarized(messages.map((m) => m.id));
  await updateGroup(group.id, { lastSummarizedAt: new Date() });

  if (opts?.send === false) {
    return { report, rows, sentToWa: false, destination };
  }
  if (destination) {
    try {
      await sendViaSession(group.session, destination, markdown);
      const sentAt = new Date();
      await markReportSent(report.id, destination, sentAt);
      return { report: { ...report, sentToWa: true, sentAt }, rows, sentToWa: true, destination };
    } catch (e) {
      return { report, rows, sentToWa: false, destination, error: e instanceof Error ? e.message : String(e) };
    }
  }
  return { report, rows, sentToWa: false, destination: null as string | null };
}
