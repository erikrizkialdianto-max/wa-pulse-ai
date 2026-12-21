import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { summarizeGroup } from "@/lib/summarizer";

const schema = z.object({ groupConfigId: z.string().min(1), send: z.boolean().optional() });

export async function POST(req: Request) {
  const denied = await requireApiAuth(req);
  if (denied) return denied;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, error: "groupConfigId wajib diisi" }, { status: 400 });

  try {
    // Manual dari dashboard: default hanya analisa/pratinjau (belum kirim WA).
    const result = await summarizeGroup(parsed.data.groupConfigId, { send: parsed.data.send ?? false });
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Gagal merangkum" }, { status: 400 });
  }
}
