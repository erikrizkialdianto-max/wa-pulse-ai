import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { encryptSecret } from "@/lib/crypto";
import { db } from "@/lib/db";
import { bridgeConfigured, bridgeRequest } from "@/lib/bridge";

export function publicSession(s: {
  id: string; name: string; bridgeSessionId: string | null; phoneNumber: string | null;
  status: string; engine: string; webhookUrl: string | null; webhookEvents: string[]; createdAt: Date;
  fonnteToken?: string | null;
}) {
  return {
    id: s.id,
    name: s.name,
    bridgeSessionId: s.bridgeSessionId,
    phoneNumber: s.phoneNumber,
    status: s.status,
    engine: s.engine,
    webhookUrl: s.webhookUrl,
    webhookEvents: s.webhookEvents,
    hasFonnteToken: Boolean(s.fonnteToken),
    createdAt: s.createdAt,
  };
}

export async function GET(req: Request) {
  const denied = await requireApiAuth(req);
  if (denied) return denied;
  const sessions = await db.session.findMany({
    orderBy: { createdAt: "asc" },
    include: { _count: { select: { messages: true, groupConfigs: true } } },
  });
  return NextResponse.json({
    sessions: sessions.map((s) => ({ ...publicSession(s), _count: s._count })),
  });
}

const createSchema = z.object({
  name: z.string().min(1).max(80),
  engine: z.enum(["BAILEYS", "WEBJS", "FONNTE"]).default("FONNTE"),
  phoneNumber: z.string().max(32).optional(),
  fonnteToken: z.string().min(8).optional(),
  webhookUrl: z.string().url().optional().or(z.literal("")),
  webhookEvents: z.array(z.string()).optional(),
});

export async function POST(req: Request) {
  const denied = await requireApiAuth(req);
  if (denied) return denied;

  const parsed = createSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: parsed.error.issues[0]?.message || "Input tidak valid" }, { status: 400 });
  }
  const data = parsed.data;

  let bridgeSessionId: string | null = null;
  let qrCode: string | null = null;
  if (data.engine === "BAILEYS" && bridgeConfigured()) {
    try {
      const { json } = await bridgeRequest("POST", "/api/sessions", { name: data.name });
      bridgeSessionId = json?.session?.id ?? null;
      qrCode = json?.session?.qrDataUrl ?? null;
    } catch { /* sesi DB tetap dibuat; bridge bisa disambungkan manual */ }
  }

  const session = await db.session.create({
    data: {
      name: data.name,
      engine: data.engine,
      phoneNumber: data.phoneNumber || null,
      fonnteToken: data.fonnteToken ? encryptSecret(data.fonnteToken) : null,
      webhookUrl: data.webhookUrl || null,
      webhookEvents: data.webhookEvents?.length ? data.webhookEvents : ["message"],
      bridgeSessionId,
      qrCode,
      status: data.engine === "FONNTE" && (data.fonnteToken || process.env.FONNTE_TOKEN) ? "WORKING" : "STOPPED",
    },
  });

  return NextResponse.json({ ok: true, session: publicSession(session) }, { status: 201 });
}
