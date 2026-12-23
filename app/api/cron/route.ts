import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { cronMatches } from "@/lib/cron";
import { AI_SCHEMA_VERSION, computePromptHash } from "@/lib/ai-meta";
import { deleteSummarizedOlderThan } from "@/lib/repositories/messages";
import { markReportsStaleForRetention, markStaleReports } from "@/lib/repositories/reports";
import { getSettings } from "@/lib/settings";
import { summarizeGroup } from "@/lib/summarizer";

const lastRunKey = new Map<string, string>();

async function authorized(req: Request) {
  const secret = process.env.CRON_SECRET || "";
  if (!secret) return false;
  // Scheduler lokal memakai x-cron-secret; Vercel Cron mengirim
  // Authorization: Bearer <CRON_SECRET> otomatis bila env CRON_SECRET ada.
  const bearer = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  return req.headers.get("x-cron-secret") === secret || bearer === secret;
}

export async function POST(req: Request) {
  if (!(await authorized(req))) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  const body = (await req.json().catch(() => ({}))) as { force?: boolean };
  const groups = await db.groupConfig.findMany({ where: { isAutoSummarize: true }, include: { session: true } });
  const due = body.force ? groups : groups.filter((g) => cronMatches(g.scheduleCron));
  const results: Array<{ groupId: string; groupName: string; ok: boolean; message: string }> = [];

  for (const group of due) {
    // Cegah dobel-run dalam menit yang sama (ticker scheduler 30 detik).
    const runKey = `${group.id}@${new Date().toISOString().slice(0, 16)}`;
    if (!body.force && lastRunKey.get(group.id) === runKey) continue;
    lastRunKey.set(group.id, runKey);
    try {
      const result = await summarizeGroup(group.id);
      results.push({ groupId: group.id, groupName: group.groupName, ok: true, message: result.sentToWa ? "terkirim ke WA" : "tersimpan (tidak terkirim)" });
    } catch (e) {
      results.push({ groupId: group.id, groupName: group.groupName, ok: false, message: e instanceof Error ? e.message : "gagal" });
    }
  }

  // Segarkan tanda basi laporan terhadap konfigurasi AI terkini,
  // lalu retensi: laporan yang sumbernya terhapus ditandai basi dulu.
  const currentSettings = await getSettings().catch(() => null);
  if (currentSettings) {
    const currentModel =
      currentSettings.aiProvider === "openrouter"
        ? currentSettings.openRouterModel
        : currentSettings.geminiModel;
    await markStaleReports({
      promptHash: computePromptHash(currentSettings.defaultSystemPrompt || ""),
      model: currentModel,
      schemaVersion: AI_SCHEMA_VERSION,
    }).catch(() => null);
  }

  // Retensi log pesan mentah (0 = tidak pernah dibersihkan).
  let retentionDeleted = 0;
  const retentionDays = currentSettings?.messageRetentionDays ?? 0;
  if (retentionDays > 0) {
    const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
    await markReportsStaleForRetention(cutoff).catch(() => null);
    retentionDeleted = (await deleteSummarizedOlderThan(cutoff)).count;
  }

  return NextResponse.json({ ok: true, ran: results.length, results, retentionDeleted });
}
