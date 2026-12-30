import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { AI_SCHEMA_VERSION, computePromptHash } from "@/lib/ai-meta";
import { buildSenderNameMap, resolveSenderDisplay } from "@/lib/repositories/contacts";
import { listReports, markStaleReports } from "@/lib/repositories/reports";
import { getSettings } from "@/lib/settings";

export async function GET(req: Request) {
  const denied = await requireApiAuth(req);
  if (denied) return denied;
  const params = new URL(req.url).searchParams;
  const parseDate = (raw: string | null, endOfDay = false) => {
    if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return undefined;
    const date = new Date(endOfDay ? `${raw}T23:59:59+07:00` : `${raw}T00:00:00+07:00`);
    return Number.isNaN(date.getTime()) ? undefined : date;
  };
  const settings = await getSettings().catch(() => null);
  if (settings) {
    await markStaleReports({
      promptHash: computePromptHash(settings.defaultSystemPrompt || ""),
      model: settings.aiProvider === "openrouter" ? settings.openRouterModel : settings.geminiModel,
      schemaVersion: AI_SCHEMA_VERSION,
    }).catch(() => null);
  }
  const reports = await listReports(
    {
      groupId: params.get("groupId") || undefined,
      q: params.get("q")?.trim() || undefined,
      from: parseDate(params.get("from")),
      to: parseDate(params.get("to"), true),
    },
    50,
  );
  // Tabulasi: pesan sumber tiap laporan (maks. 250 id) untuk tabel per
  // pengirim di UI. Diambil dari kolom sourceMessageIds yang tersimpan.
  const wanted = new Set(reports.flatMap((r) => (r.sourceMessageIds ?? []).slice(0, 250)));
  const sourceMessages = wanted.size
    ? await db.messageLog
        .findMany({
          where: { id: { in: [...wanted] } },
          select: {
            id: true, timestamp: true, senderName: true, senderNumber: true,
            messageType: true, content: true, aiVisionNote: true,
          },
          orderBy: { timestamp: "asc" },
        })
        .catch(() => [])
    : [];
  const byId = new Map(sourceMessages.map((m) => [m.id, m]));

  // Resolusi nama pengirim untuk baris laporan lama: penjual numerik
  // digantikan nama dari cache lokal bila tersedia (penjualDisplay).
  const nameMap = await buildSenderNameMap().catch(() => new Map<string, string>());
  const resolvedReports = reports.map((r) => ({
    ...r,
    tabulasi: (r.sourceMessageIds ?? []).slice(0, 250).map((id) => byId.get(id)).filter(Boolean),
    structuredData: Array.isArray(r.structuredData)
      ? (r.structuredData as Array<Record<string, unknown>>).map((row) => ({
          ...row,
          penjualDisplay:
            typeof row.penjual === "string"
              ? resolveSenderDisplay(row.penjual, String(row.penjual), nameMap)
              : row.penjual,
        }))
      : r.structuredData,
  }));
  return NextResponse.json({ reports: resolvedReports });
}
