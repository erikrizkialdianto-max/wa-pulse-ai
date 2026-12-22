import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { findReportWithGroup, markReportSent } from "@/lib/repositories/reports";
import { sendViaSession } from "@/lib/whatsapp/send";
import { buildReportSendText, resolveReportDestination } from "@/lib/summarizer";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireApiAuth(req);
  if (denied) return denied;
  const { id } = await params;

  const report = await findReportWithGroup(id);
  if (!report) return NextResponse.json({ ok: false, error: "Laporan tidak ditemukan" }, { status: 404 });

  const destination = resolveReportDestination(report.group.targetRecipient, report.group.session.phoneNumber, report.group.groupJid);
  try {
    await sendViaSession(
      report.group.session,
      destination,
      buildReportSendText(report.group.groupName, report.markdownSummary, report.conclusion),
    );
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "Gagal mengirim ulang" },
      { status: 502 },
    );
  }

  const updated = await markReportSent(id, destination, new Date());
  return NextResponse.json({ ok: true, sentToWa: updated.sentToWa, destination });
}
