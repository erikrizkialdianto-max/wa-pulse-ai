import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { bridgeConfigured, bridgeRequest } from "@/lib/bridge";
import { encryptSecret } from "@/lib/crypto";
import { db } from "@/lib/db";
import { publicSession } from "@/app/api/sessions/route";

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireApiAuth(req);
  if (denied) return denied;
  const { id } = await params;
  const session = await db.session.findUnique({ where: { id } });
  if (!session) return NextResponse.json({ ok: false, error: "Sesi tidak ditemukan" }, { status: 404 });

  if (session.bridgeSessionId && bridgeConfigured()) {
    await bridgeRequest("DELETE", `/api/sessions/${session.bridgeSessionId}`).catch(() => null);
  }
  await db.session.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}

export { publicSession };

const patchSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  phoneNumber: z.string().max(32).nullable().optional(),
  fonnteToken: z.string().optional(),
  webhookUrl: z.string().max(500).nullable().optional(),
  webhookEvents: z.array(z.string()).optional(),
});

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireApiAuth(req);
  if (denied) return denied;
  const { id } = await params;
  const parsed = patchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, error: parsed.error.issues[0]?.message }, { status: 400 });

  const data = { ...parsed.data };
  const update: Record<string, unknown> = { ...data };
  if (typeof data.fonnteToken === "string") {
    update.fonnteToken = data.fonnteToken ? encryptSecret(data.fonnteToken) : null;
  }
  const updated = await db.session.update({ where: { id }, data: update as never });
  return NextResponse.json({ ok: true, session: publicSession(updated) });
}
