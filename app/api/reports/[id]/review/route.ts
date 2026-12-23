import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { concludeFromRows } from "@/lib/ai";
import { listByPeriod } from "@/lib/repositories/messages";
import { computePromptHash } from "@/lib/ai-meta";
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

  try {
    const periodMessages = mergeConsecutiveMessages(
      await listByPeriod(report.group.sessionId, report.group.groupJid, report.periodStart, report.periodEnd),
    );
    const conclusion = await concludeFromRows({
      rows: (report.structuredData ?? []) as unknown as Parameters<typeof concludeFromRows>[0]["rows"],
      prompt,
      groupName: report.group.groupName,
      contextMessages: periodMessages,
    });
    if (!conclusion.trim()) {
      return NextResponse.json({ ok: false, error: "AI tidak menghasilkan kesimpulan." }, { status: 502 });
    }
    const updated = await setReportConclusionMeta(id, conclusion.trim(), {
      model: settings.aiProvider === "openrouter" ? settings.openRouterModel : settings.geminiModel,
      promptHash: computePromptHash(prompt),
    });
    return NextResponse.json({ ok: true, conclusion: updated.conclusion, report: updated });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "Gagal membuat kesimpulan" },
      { status: 502 },
    );
  }
}
