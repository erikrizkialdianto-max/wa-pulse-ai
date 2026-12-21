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
  const [messagesToday, summariesTotal, reportsSent] = await Promise.all([
    db.messageLog.count({ where: { timestamp: { gte: today.start, lt: today.end } } }),
    db.summaryReport.count(),
    db.summaryReport.count({ where: { sentToWa: true } }),
  ]);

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
      webhookDeliveryRate: summariesTotal === 0 ? 100 : Math.round((reportsSent / summariesTotal) * 1000) / 10,
    },
    sessions: sessions.map(publicSession),
    chart,
  });
}
