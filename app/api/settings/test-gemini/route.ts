import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { testAiConnection } from "@/lib/ai";
import { getSettings } from "@/lib/settings";

const schema = z.object({
  provider: z.enum(["gemini", "openrouter"]).optional(),
  apiKey: z.string().optional(),
  model: z.string().optional(),
});

export async function POST(req: Request) {
  const denied = await requireApiAuth(req);
  if (denied) return denied;
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  const settings = await getSettings();
  const provider = (parsed.success && parsed.data.provider) || settings.aiProvider || "gemini";
  const model = (parsed.success && parsed.data.model) || (provider === "openrouter" ? settings.openRouterModel : settings.geminiModel);
  const apiKey =
    (parsed.success && parsed.data.apiKey) ||
    (provider === "openrouter" ? settings.openRouterApiKey : settings.geminiApiKey);

  if (!apiKey) {
    return NextResponse.json(
      { ok: false, error: provider === "openrouter" ? "OPENROUTER_API_KEY belum diatur." : "GEMINI_API_KEY belum diatur." },
      { status: 400 },
    );
  }

  try {
    const reply = await testAiConnection(provider, apiKey, model);
    return NextResponse.json({ ok: true, reply, provider, model });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Tes gagal" }, { status: 400 });
  }
}
