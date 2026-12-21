import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { jakartaDayRange } from "@/lib/cron";
import { publicSession } from "@/app/api/sessions/route";

export async function GET(req: Request) {
  const denied = await requireApiAuth(req);
  if (denied) return denied;

  const sessions = await db.session.findMany({ orderBy: { createdAt: "asc" } });
  const today = await jakartaDayRange(0);
  const [messagesToday, summariesTotal, deliveryReports] = await Promise.all([
    db.messageLog.count({ where: { timestamp: { gte: today.start, lt: today.end } } }),
    db.summaryReport.count(),
    // Hanya laporan yang benar-benar dieksekusi: sesi pemiliknya tidak STOPPED.
    db.summaryReport.findMany({
      select: { sentToWa: true, group: { select: { session: { select: { status: true } } } } },
    }),
  ]);
  const executedReports = deliveryReports.filter((r) => r.group.session.status !== "STOPPED");
  const reportsSent = executedReports.filter((r) => r.sentToWa).length;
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
  return NextResponse.json({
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
  });
}
