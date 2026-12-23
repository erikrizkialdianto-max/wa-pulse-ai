import type { SummaryRow } from "@/lib/ai";
import { concludeFromRows, summarizeFreeText, summarizeStructured } from "@/lib/ai";
import { displaySenderName, estimateTokens, mergeConsecutiveMessages } from "@/lib/message-grouping";
import { indexReportSections } from "@/lib/ai-index";
import { db } from "@/lib/db";
import { AI_PROMPT_VERSION, AI_SCHEMA_VERSION, computePromptHash, computeSourceHash, sha256Hex, toAiErrorCode } from "@/lib/ai-meta";
import { claimAiJob, failAiJob, findAiJobByKey } from "@/lib/repositories/ai-jobs";
import { findGroupWithSession, updateGroup } from "@/lib/repositories/groups";
import { listUnsummarized } from "@/lib/repositories/messages";
import { markReportSent, setReportConclusionMeta } from "@/lib/repositories/reports";

/** Teks yang dikirim ke WA: kesimpulan tahap 2 bila ada, else tabel hasil ekstraksi. */
export function buildReportSendText(groupName: string, markdownSummary: string, conclusion: string | null | undefined): string {
  return conclusion?.trim()
    ? `🛵 *Ringkasan ${groupName}*\n\n${conclusion.trim()}`
    : markdownSummary;
}
import { normalizeRecipient } from "@/lib/phone";
import { getSettings } from "@/lib/settings";
import { sendViaSession } from "@/lib/whatsapp/send";

type ReportSourceMessage = { timestamp: Date; senderName: string; senderNumber?: string; content: string };

/**
 * Petakan hasil ringkasan ke kelompok-kelompok kecil per penjual
 * (urutan kemunculan pertama dipertahankan) dan kaitkan tiap kelompok
 * dengan pesan sumbernya, agar sumber mudah dikumpulkan per kelompok.
 */
export function rowsToMarkdown(rows: SummaryRow[], groupName: string, fallbackMessages?: ReportSourceMessage[]): string {
  const timeLabel = (d: Date): string => d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
  const normKey = (v: string): string => v.trim().toLowerCase();

  // Sumber per pengirim: kunci label tampil, nama asli, dan nomor.
  const sourcesBySender = new Map<string, ReportSourceMessage[]>();
  for (const m of fallbackMessages ?? []) {
    const label = displaySenderName(m.senderName, m.senderNumber, groupName);
    for (const key of new Set([normKey(label), normKey(m.senderName ?? ""), normKey(m.senderNumber ?? "")])) {
      if (!key) continue;
      const list = sourcesBySender.get(key) ?? [];
      if (!list.includes(m)) list.push(m);
      sourcesBySender.set(key, list);
    }
  }

  if (!rows.length) {
    // Fallback: kelompokkan pesan sumber per pengirim, bukan daftar datar.
    const bySender = new Map<string, ReportSourceMessage[]>();
    const labels = new Map<string, string>();
    for (const m of fallbackMessages ?? []) {
      const label = displaySenderName(m.senderName, m.senderNumber, groupName);
      const key = normKey(label);
      labels.set(key, label);
      const list = bySender.get(key) ?? [];
      list.push(m);
      bySender.set(key, list);
    }
    const sections = [...bySender.entries()].map(([key, msgs], i) => {
      const lines = msgs.map((m) => `- ${timeLabel(m.timestamp)}: ${m.content.slice(0, 200)}`);
      return `*Kelompok ${i + 1} — ${labels.get(key)}* (${msgs.length} pesan)\n${lines.join("\n")}`;
    });
    return `🛵 *Ringkasan ${groupName}*\n\nTidak ada unit/harga jual-beli terstruktur kali ini. Isi pesan per pengirim:\n\n${sections.join("\n\n") || "- (tidak ada pesan)"}`;
  }

  // Kelompokkan baris per penjual, pertahankan urutan pertama muncul.
  const clusters = new Map<string, { label: string; rows: SummaryRow[] }>();
  for (const r of rows) {
    const key = normKey(r.penjual) || "tidak diketahui";
    const cluster = clusters.get(key) ?? { label: r.penjual?.trim() || "Tidak diketahui", rows: [] };
    cluster.rows.push(r);
    clusters.set(key, cluster);
  }

  const sections = [...clusters.entries()].map(([key, cluster], i) => {
    const table = cluster.rows
      .map((r) => `| ${r.waktu} | ${r.item} — ${r.spesifikasi} | ${r.harga} | ${r.media} |`)
      .join("\n");
    const sources = (sourcesBySender.get(key) ?? []).slice(0, 5);
    const sourceBlock = sources.length
      ? `\nSumber (${(sourcesBySender.get(key) ?? []).length} pesan):\n${sources.map((m) => `- ${timeLabel(m.timestamp)}: ${m.content.slice(0, 120)}`).join("\n")}`
      : "";
    return `*Kelompok ${i + 1} — ${cluster.label}* (${cluster.rows.length} unit)\n| Waktu | Unit & Spesifikasi | Harga | Media |\n|---|---|---|---|\n${table}${sourceBlock}`;
  });

  return `🛵 *Ringkasan ${groupName}*\n\n${sections.join("\n\n")}`;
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

  // Provenans & idempotensi job AI (/aiapp A3): kunci dari sumber + prompt + model.
  const sourceHash = computeSourceHash(messages);
  const promptHash = computePromptHash(systemPrompt);
  const modelName = settings.aiProvider === "openrouter" ? settings.openRouterModel : settings.geminiModel;
  const idempotencyKey = sha256Hex(
    [group.id, sourceHash, promptHash, settings.aiProvider, modelName, "summarize"].join("|"),
  );
  const existingJob = await findAiJobByKey(idempotencyKey).catch(() => null);
  if (
    existingJob &&
    (existingJob.status === "running" || existingJob.status === "pending") &&
    Date.now() - existingJob.updatedAt.getTime() < 15 * 60_000
  ) {
    throw new Error("Ringkasan grup ini sedang diproses.");
  }
  const job = await claimAiJob({
    kind: "summarize",
    groupId: group.id,
    idempotencyKey,
    provenance: { model: modelName, provider: settings.aiProvider, promptHash, sourceHash },
  }).catch(() => null);

  const mergedMessages = mergeConsecutiveMessages(messages);
  let rows;
  let markdown: string;
  try {
    rows = await summarizeStructured({
      messages: mergedMessages,
      systemPrompt,
      groupName: group.groupName,
    });

    let md = rowsToMarkdown(rows, group.groupName, messages);
    if (!rows.length) {
      // Ekstraksi terstruktur kosong (mis. obrolan kasual tanpa unit/harga):
      // pakai ringkasan teks bebas dari prompt master, bukan daftar mentah.
      const freeText = await summarizeFreeText({ messages: mergedMessages, systemPrompt, groupName: group.groupName }).catch(() => "");
      if (freeText.trim()) {
        md = `🛵 *Ringkasan ${group.groupName}*\n\n${freeText.trim()}`;
      }
    }
    markdown = md;
  } catch (e) {
    if (job) await failAiJob(job.id, toAiErrorCode(e));
    throw e;
  }

  const periodStart = messages[0].timestamp;
  const periodEnd = messages[messages.length - 1].timestamp;

  const destination = resolveReportDestination(group.targetRecipient, group.session.phoneNumber, group.groupJid);

  const messageIds = messages.map((m) => m.id);
  const report = await db.$transaction(async (tx) => {
    const created = await tx.summaryReport.create({
      data: {
        group: { connect: { id: group.id } },
        periodStart,
        periodEnd,
        structuredData: rows as never,
        markdownSummary: markdown,
        sentToWa: false,
        destination,
        messageCount: messages.length,
        estimatedTokens: estimateTokens(messages),
        model: modelName,
        provider: settings.aiProvider,
        promptHash,
        promptVersion: AI_PROMPT_VERSION,
        sourceHash,
        sourceMessageIds: messageIds,
        aiStatus: "sukses",
        processedAt: new Date(),
        schemaVersion: AI_SCHEMA_VERSION,
      },
    });
    await tx.messageLog.updateMany({
      where: { id: { in: messageIds } },
      data: { isSummarized: true },
    });
    if (job) {
      await tx.aiJob.update({
        where: { id: job.id },
        data: { status: "sukses", finishedAt: new Date(), errorCode: null, reportId: created.id },
      });
    }
    return created;
  });
  await updateGroup(group.id, { lastSummarizedAt: new Date() });
  await indexReportSections({
    reportId: report.id,
    groupId: group.id,
    groupJid: group.groupJid,
    groupName: group.groupName,
    rows,
    periodEnd,
  }).catch(() => 0);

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
          await setReportConclusionMeta(report.id, conclusion.trim(), {
            model: modelName,
            promptHash: computePromptHash(group.customPrompt),
          });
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
