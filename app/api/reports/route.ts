import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { db } from "@/lib/db";

export async function GET(req: Request) {
  const denied = await requireApiAuth(req);
  if (denied) return denied;
  const groupId = new URL(req.url).searchParams.get("groupId") || undefined;
  const reports = await db.summaryReport.findMany({
    where: groupId ? { groupId } : undefined,
    orderBy: { createdAt: "desc" },
    take: 20,
    include: { group: { select: { groupName: true, groupJid: true } } },
  });
  return NextResponse.json({ reports });
}
