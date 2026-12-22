import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { sendViaSession } from "@/lib/whatsapp/send";
import { resolveReportDestination } from "@/lib/summarizer";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireApiAuth(req);
  if (denied) return denied;
  const { id } = await params;

  const report = await db.summaryReport.findUnique({
    where: { id },
    include: { group: { include: { session: true } } },
  });
  if (!report) return NextResponse.json({ ok: false, error: "Laporan tidak ditemukan" }, { status: 404 });

  const destination = resolveReportDestination(report.group.targetRecipient, report.group.session.phoneNumber, report.group.groupJid);
  try {
    await sendViaSession(report.group.session, destination, report.markdownSummary);
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "Gagal mengirim ulang" },
      { status: 502 },
    );
  }

  const updated = await db.summaryReport.update({ where: { id }, data: { sentToWa: true, destination, sentAt: new Date() } });
  return NextResponse.json({ ok: true, sentToWa: updated.sentToWa, destination });
}
