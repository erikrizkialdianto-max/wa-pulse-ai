import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { listReports } from "@/lib/repositories/reports";

export async function GET(req: Request) {
  const denied = await requireApiAuth(req);
  if (denied) return denied;
  const params = new URL(req.url).searchParams;
  const parseDate = (raw: string | null, endOfDay = false) => {
    if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return undefined;
    const date = new Date(endOfDay ? `${raw}T23:59:59+07:00` : `${raw}T00:00:00+07:00`);
    return Number.isNaN(date.getTime()) ? undefined : date;
  };
  const reports = await listReports(
    {
      groupId: params.get("groupId") || undefined,
      q: params.get("q")?.trim() || undefined,
      from: parseDate(params.get("from")),
      to: parseDate(params.get("to"), true),
    },
    50,
  );
  return NextResponse.json({ reports });
}
