import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { concludeFromRows } from "@/lib/ai";
import { listByPeriod } from "@/lib/repositories/messages";
import { computePromptHash, computeSourceHash, sha256Hex, toAiErrorCode } from "@/lib/ai-meta";
import { claimAiJob, failAiJob, finishAiJob } from "@/lib/repositories/ai-jobs";
import { recordAiAudit } from "@/lib/repositories/ai-audit";
import { setReportConclusionMeta } from "@/lib/repositories/reports";
import { findReportWithGroup } from "@/lib/repositories/reports";
import { mergeConsecutiveMessages } from "@/lib/message-grouping";
import { getSettings } from "@/lib/settings";

const schema = z.object({ prompt: z.string().max(4000).optional() });

/**
 * Tahap 2 — kesimpulan dari data hasil ekstraksi mengikuti prompt pengguna.
 * Prompt diambil dari body bila dikirim, else prompt khusus grup,
 * else prompt master. Hasil disimpan di SummaryReport.conclusion.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireApiAuth(req);
  if (denied) return denied;
  const { id } = await params;

  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ ok: false, error: parsed.error.issues[0]?.message }, { status: 400 });

  const report = await findReportWithGroup(id);
  if (!report) return NextResponse.json({ ok: false, error: "Laporan tidak ditemukan" }, { status: 404 });

  const settings = await getSettings();
  const prompt = parsed.data.prompt?.trim() || report.group.customPrompt?.trim() || settings.defaultSystemPrompt;

  const periodMessages = mergeConsecutiveMessages(
    await listByPeriod(report.group.sessionId, report.group.groupJid, report.periodStart, report.periodEnd),
  );
  const modelName = settings.aiProvider === "openrouter" ? settings.openRouterModel : settings.geminiModel;
  const promptHash = computePromptHash(prompt);
  const sourceHash = computeSourceHash(periodMessages);
  const job = await claimAiJob({
    kind: "conclusion",
    groupId: report.groupId,
    idempotencyKey: sha256Hex([id, promptHash, sourceHash, modelName, "conclusion"].join("|")),
    provenance: { model: modelName, provider: settings.aiProvider, promptHash, sourceHash },
  }).catch(() => null);

  try {
    const conclusion = await concludeFromRows({
      rows: (report.structuredData ?? []) as unknown as Parameters<typeof concludeFromRows>[0]["rows"],
      prompt,
      groupName: report.group.groupName,
      contextMessages: periodMessages,
    });
    if (!conclusion.trim()) {
      if (job) await failAiJob(job.id, "EMPTY_RESULT");
      await recordAiAudit({ channel: "review", question: prompt, outcome: "gagal", reason: "EMPTY_RESULT", mode: "llm" });
      return NextResponse.json({ ok: false, error: "AI tidak menghasilkan kesimpulan." }, { status: 502 });
    }
    const updated = await setReportConclusionMeta(id, conclusion.trim(), {
      model: modelName,
      promptHash,
    });
    if (job) await finishAiJob(job.id, id);
    await recordAiAudit({ channel: "review", question: prompt, outcome: "answered", reason: "OK", sourceIds: [id], mode: "llm" });
    return NextResponse.json({ ok: true, conclusion: updated.conclusion, report: updated });
  } catch (e) {
    if (job) await failAiJob(job.id, toAiErrorCode(e));
    await recordAiAudit({ channel: "review", question: prompt, outcome: "gagal", reason: toAiErrorCode(e), mode: "llm" });
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "Gagal membuat kesimpulan" },
      { status: 502 },
    );
  }
}
