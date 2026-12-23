import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { concludeFromRows } from "@/lib/ai";
import { listByPeriod } from "@/lib/repositories/messages";
import { computePromptHash } from "@/lib/ai-meta";
import { setReportConclusionMeta } from "@/lib/repositories/reports";
import { findReportWithGroup } from "@/lib/repositories/reports";
import { mergeConsecutiveMessages } from "@/lib/message-grouping";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";

/** Rentang satu hari penuh (Asia/Jakarta) yang memuat tanggal acuan. */
function jakartaDayRangeFor(date: Date): { start: Date; end: Date } {
  const day = date.toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
  const start = new Date(`${day}T00:00:00+07:00`);
  return { start, end: new Date(start.getTime() + 24 * 60 * 60 * 1000) };
}

const schema = z.object({ prompt: z.string().max(4000).optional() });

/**
 * Tahap 2 — kesimpulan dari data hasil ekstraksi mengikuti prompt pengguna.
 * Prompt diambil dari body bila dikirim, else prompt khusus grup,
 * else prompt master. Hasil disimpan di SummaryReport.conclusion.
 * Konteksnya HARI PENUH laporan ini (bukan hanya batch terpilih):
 * semua baris terstruktur dan pesan pada hari yang sama (Asia/Jakarta)
 * digabung, agar kesimpulan "dari pagi sampai saat ini" benar-benar
 * mencakup keseluruhan hari.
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
    const { start: dayStart, end: dayEnd } = jakartaDayRangeFor(report.periodEnd);
    const dayReports = await db.summaryReport.findMany({
      where: {
        groupId: report.groupId,
        periodStart: { lt: dayEnd },
        periodEnd: { gte: dayStart },
      },
      orderBy: { periodStart: "asc" },
      select: { structuredData: true },
    });
    const dayRows = dayReports.flatMap(
      (r) => (r.structuredData ?? []) as unknown as Parameters<typeof concludeFromRows>[0]["rows"],
    );
    // Konteks dibatasi 500 pesan TERAKHIR hari itu agar panggilan model
    // tetap cepat pada hari yang sangat ramai.
    const rawDayMessages = await listByPeriod(report.group.sessionId, report.group.groupJid, dayStart, dayEnd, {
      take: 500,
      latestFirst: true,
    });
    const periodMessages = mergeConsecutiveMessages([...rawDayMessages].reverse());
    const conclusion = await concludeFromRows({
      rows: dayRows.length ? dayRows : ((report.structuredData ?? []) as unknown as Parameters<typeof concludeFromRows>[0]["rows"]),
      prompt: `${prompt}\n\nCakupan data berikut adalah SELURUH hari ini (${dayStart.toISOString()} s/d ${dayEnd.toISOString()}), gabungan semua laporan hari ini — simpulkan dari pagi sampai saat ini, bukan hanya batch terakhir.`,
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
