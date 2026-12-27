import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { jakartaDayRange } from "@/lib/cron";
import { publicSession } from "@/app/api/sessions/route";

// Cache 5 detik: Overview + Topbar sama-sama mem-poll endpoint ini dan
// saat history-sync membanjiri DB, respons agregat tidak perlu dihitung
// ulang untuk tiap panggilan beruntun.
let statusCache: { at: number; payload: unknown } | null = null;

export async function GET(req: Request) {
  const denied = await requireApiAuth(req);
  if (denied) return denied;
  if (statusCache && Date.now() - statusCache.at < 5000) {
    return NextResponse.json(statusCache.payload);
  }

  const sessions = await db.session.findMany({ orderBy: { createdAt: "asc" } });
  const today = await jakartaDayRange(0);
  // Hari ini untuk nomor aktif saja: tidak sebelum pairing nomor sekarang,
  // dan hanya pesan sesi nomor aktif yang dihitung.
  const activeSession = sessions
    .filter((s) => s.engine === "BAILEYS" && s.status === "WORKING")
    .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())[0] ?? null;
  const pairedAt = activeSession?.pairedAt ?? null;
  const todayStart = pairedAt && pairedAt > today.start ? pairedAt : today.start;
  const executedWhere = { group: { session: { status: { not: "STOPPED" as const } } } };
  const [messagesToday, summariesTotal, executedCount, sentCount] = await Promise.all([
    db.messageLog.count({
      where: {
        timestamp: { gte: todayStart, lt: today.end },
        ...(activeSession ? { sessionId: activeSession.id } : {}),
      },
    }),
    db.summaryReport.count(),
    // Hanya laporan yang benar-benar dieksekusi: sesi pemiliknya tidak STOPPED.
    // Dua count agregat di DB, bukan memuat semua baris laporan ke memori.
    db.summaryReport.count({ where: executedWhere }),
    db.summaryReport.count({ where: { ...executedWhere, sentToWa: true } }),
  ]);
  const executedReports = { length: executedCount };
  const reportsSent = sentCount;
  const webhookDeliveryRate =
    executedReports.length === 0 ? 100 : Math.round((reportsSent / executedReports.length) * 1000) / 10;

  const chart = [];
  for (let offset = -6; offset <= 0; offset++) {
    const range = await jakartaDayRange(offset);
    const [inbound, sentReports] = await Promise.all([
      db.messageLog.count({ where: { timestamp: { gte: range.start, lt: range.end } } }),
      db.summaryReport.count({ where: { sentToWa: true, createdAt: { gte: range.start, lt: range.end } } }),
    ]);
    chart.push({ date: range.key, inbound, outbound: sentReports });
  }

  const working = sessions.filter((s) => s.status === "WORKING").length;
  const payload = {
    ok: true,
    kpi: {
      activeSessions: `${working} / ${sessions.length} Connected`,
      messagesToday,
      summariesGenerated: summariesTotal,
      webhookDeliveryRate,
      webhookExecutedReports: executedReports.length,
      webhookSentReports: reportsSent,
    },
    sessions: sessions.map(publicSession),
    chart,
  };
  statusCache = { at: Date.now(), payload };
  return NextResponse.json(payload);
}
