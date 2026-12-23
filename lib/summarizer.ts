import type { SummaryRow } from "@/lib/ai";
import { concludeFromRows, summarizeFreeText, summarizeStructured } from "@/lib/ai";
import { displaySenderName, estimateTokens, mergeConsecutiveMessages } from "@/lib/message-grouping";
import { findGroupWithSession, updateGroup } from "@/lib/repositories/groups";
import { listUnsummarized, markSummarized } from "@/lib/repositories/messages";
import { createReport, markReportSent, setReportConclusion } from "@/lib/repositories/reports";

/** Teks yang dikirim ke WA: kesimpulan tahap 2 bila ada, else tabel hasil ekstraksi. */
export function buildReportSendText(groupName: string, markdownSummary: string, conclusion: string | null | undefined): string {
  return conclusion?.trim()
    ? `🛵 *Ringkasan ${groupName}*\n\n${conclusion.trim()}`
    : markdownSummary;
}
import { normalizeRecipient } from "@/lib/phone";
import { getSettings } from "@/lib/settings";
import { sendViaSession } from "@/lib/whatsapp/send";

export function rowsToMarkdown(rows: SummaryRow[], groupName: string, fallbackMessages?: { timestamp: Date; senderName: string; senderNumber?: string; content: string }[]): string {
  if (!rows.length) {
    const lines = (fallbackMessages ?? []).map(
      (m) => `- ${m.timestamp.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })} *${displaySenderName(m.senderName, m.senderNumber, groupName)}*: ${m.content.slice(0, 200)}`,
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
  // Tahap 1 — ekstraksi data SELALU memakai prompt master, agar Hasil
  // Rangkuman berisi data mentah terstruktur yang konsisten. Prompt khusus
  // grup dipakai di tahap 2 (kesimpulan saat Review/kirim), bukan di sini.
  const systemPrompt =
    settings.defaultSystemPrompt || "Kelompokkan pesan jual-beli menjadi tabel ringkas.";
  const mergedMessages = mergeConsecutiveMessages(messages);
  const rows = await summarizeStructured({
    messages: mergedMessages,
    systemPrompt,
    groupName: group.groupName,
  });

  const periodStart = messages[0].timestamp;
  const periodEnd = messages[messages.length - 1].timestamp;
  let markdown = rowsToMarkdown(rows, group.groupName, messages);
  if (!rows.length) {
    // Ekstraksi terstruktur kosong (mis. obrolan kasual tanpa unit/harga):
    // pakai ringkasan teks bebas dari prompt master, bukan daftar mentah.
    const freeText = await summarizeFreeText({ messages: mergedMessages, systemPrompt, groupName: group.groupName }).catch(() => "");
    if (freeText.trim()) {
      markdown = `🛵 *Ringkasan ${group.groupName}*\n\n${freeText.trim()}`;
    }
  }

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
      // Pengiriman otomatis terjadwal: bila grup punya prompt khusus,
      // kirim kesimpulannya; tanpa prompt khusus kirim tabel ekstraksi.
      let sendText = markdown;
      if (group.customPrompt) {
        const conclusion = await concludeFromRows({ rows, prompt: group.customPrompt, groupName: group.groupName, contextMessages: mergedMessages }).catch(() => "");
        if (conclusion.trim()) {
          await setReportConclusion(report.id, conclusion.trim());
          sendText = buildReportSendText(group.groupName, markdown, conclusion);
        }
      }
      await sendViaSession(group.session, destination, sendText);
      const sentAt = new Date();
      await markReportSent(report.id, destination, sentAt);
      return { report: { ...report, sentToWa: true, sentAt }, rows, sentToWa: true, destination };
    } catch (e) {
      return { report, rows, sentToWa: false, destination, error: e instanceof Error ? e.message : String(e) };
    }
  }
  return { report, rows, sentToWa: false, destination: null as string | null };
}
