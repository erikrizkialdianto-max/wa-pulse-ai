import { NextResponse } from "next/server";
import { rebuildIndex } from "@/lib/ai-index";
import { requireApiAuth } from "@/lib/auth";

/** Bangun ulang indeks retrieval lokal dari pesan & laporan tersimpan (khusus admin/full). */
export async function POST(req: Request) {
  const denied = await requireApiAuth(req);
  if (denied) return denied;
  try {
    const result = await rebuildIndex();
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "Gagal membangun ulang indeks" },
      { status: 500 },
    );
  }
}
