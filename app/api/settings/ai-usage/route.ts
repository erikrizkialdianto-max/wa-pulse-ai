import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { getAiUsageToday } from "@/lib/repositories/ai-usage";

/** Kuota AI hari ini (Pacific) untuk peringatan di halaman Webhooks & API. */
export async function GET(req: Request) {
  const denied = await requireApiAuth(req);
  if (denied) return denied;
  const usage = await getAiUsageToday();
  return NextResponse.json({ ok: true, ...usage });
}
