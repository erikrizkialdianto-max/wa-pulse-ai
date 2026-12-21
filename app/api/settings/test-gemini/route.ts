import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { testGeminiKey } from "@/lib/ai";
import { getSettings } from "@/lib/settings";

const schema = z.object({ apiKey: z.string().optional() });

export async function POST(req: Request) {
  const denied = await requireApiAuth(req);
  if (denied) return denied;
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  const settings = await getSettings();
  const apiKey = (parsed.success && parsed.data.apiKey) || settings.geminiApiKey;
  if (!apiKey) return NextResponse.json({ ok: false, error: "API key Gemini belum diatur." }, { status: 400 });

  try {
    const reply = await testGeminiKey(apiKey);
    return NextResponse.json({ ok: true, reply });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Tes gagal" }, { status: 400 });
  }
}
