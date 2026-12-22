import path from "node:path";
import { NextResponse } from "next/server";
import { readCommitHash } from "@/lib/commit-hash";
import { db } from "@/lib/db";

/**
 * Health check Fase 5: 200 bila komponen wajib (database) sehat,
 * 503 bila mati — smoke test pasca-deploy mencocokkan field `commit`.
 */
export async function GET() {
  const commit = readCommitHash(path.join(process.cwd(), ".git"));
  try {
    await db.$queryRaw`SELECT 1`;
    return NextResponse.json({
      status: "ok",
      commit,
      uptimeSeconds: Math.round(process.uptime()),
      checks: { database: true },
    });
  } catch {
    return NextResponse.json(
      { status: "degraded", commit, checks: { database: false } },
      { status: 503 },
    );
  }
}
