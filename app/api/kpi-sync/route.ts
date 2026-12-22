import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { kpiSyncPayloadSchema } from "@/lib/kpi-sync-schema";
import { listKpiRecords, upsertKpiBatch } from "@/lib/repositories/kpi-sync";

/**
 * Penerima KPI sync dari CakraHR (KpiSyncService::push).
 * Auth: Bearer KPI_SYNC_TOKEN (env, dibandingkan timing-safe).
 * GET untuk dashboard memakai auth sesi/API key yang berlaku.
 */
function authorized(req: Request): boolean {
  const expected = process.env.KPI_SYNC_TOKEN || "";
  const bearer = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || "";
  if (!expected || !bearer) return false;
  const a = crypto.createHash("sha256").update(bearer).digest();
  const b = crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

export async function POST(req: Request) {
  if (!authorized(req)) {
    return NextResponse.json({ ok: false, error: "Token KPI sync tidak valid." }, { status: 401 });
  }

  const parsed = kpiSyncPayloadSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: "Payload KPI tidak valid.", issues: parsed.error.issues.map((i) => i.message) },
      { status: 422 },
    );
  }

  const result = await upsertKpiBatch(parsed.data);
  return NextResponse.json({ ok: true, ...result });
}

export async function GET(req: Request) {
  const denied = await requireApiAuth(req);
  if (denied) return denied;

  const periode = new URL(req.url).searchParams.get("periode") || undefined;
  const records = await listKpiRecords(periode, 500);
  return NextResponse.json({ records, total: records.length });
}
