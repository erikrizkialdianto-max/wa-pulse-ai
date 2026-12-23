import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { searchMessagesFts } from "@/lib/group-summary-service";

/** Pencarian kata kunci instan (PostgreSQL FTS/GIN) — tanpa panggilan LLM. */
export async function GET(req: Request) {
  const denied = await requireApiAuth(req);
  if (denied) return denied;

  const params = new URL(req.url).searchParams;
  const q = params.get("q")?.trim() ?? "";
  const groupJid = params.get("groupJid") || undefined;
  if (!q) return NextResponse.json({ ok: true, results: [] });

  const hits = await searchMessagesFts(q, groupJid, 20).catch(() => []);
  return NextResponse.json({
    ok: true,
    results: hits.map((h) => ({ ...h, content: h.content.slice(0, 280) })),
  });
}
