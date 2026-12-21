import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { sendViaSession } from "@/lib/whatsapp/send";

const schema = z.object({
  sessionId: z.string().min(1),
  chatId: z.string().min(3),
  message: z.string().min(1).max(60000),
});

export async function POST(req: Request) {
  const denied = await requireApiAuth(req);
  if (denied) return denied;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, error: parsed.error.issues[0]?.message }, { status: 400 });

  const session = await db.session.findUnique({ where: { id: parsed.data.sessionId } });
  if (!session) return NextResponse.json({ ok: false, error: "Sesi tidak ditemukan" }, { status: 404 });

  try {
    await sendViaSession(session, parsed.data.chatId, parsed.data.message);
    return NextResponse.json({ ok: true, sentTo: parsed.data.chatId });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Gagal mengirim" }, { status: 502 });
  }
}
