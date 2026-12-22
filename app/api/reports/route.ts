import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { listReports } from "@/lib/repositories/reports";

export async function GET(req: Request) {
  const denied = await requireApiAuth(req);
  if (denied) return denied;
  const groupId = new URL(req.url).searchParams.get("groupId") || undefined;
  const reports = await listReports(groupId, 20);
  return NextResponse.json({ reports });
}
