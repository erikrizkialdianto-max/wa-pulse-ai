import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { bridgeConfigured, bridgeRequest } from "@/lib/bridge";
import { publicSession } from "@/app/api/sessions/route";

const schema = z.object({ action: z.enum(["start", "stop", "restart", "logout"]) });

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireApiAuth(req);
  if (denied) return denied;
  const { id } = await params;
  const session = await db.session.findUnique({ where: { id } });
  if (!session) return NextResponse.json({ ok: false, error: "Sesi tidak ditemukan" }, { status: 404 });

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Action tidak dikenal" }, { status: 400 });
  const { action } = parsed.data;

  // Teruskan ke bridge Baileys bila sesi terkait bridge.
  if (session.bridgeSessionId && bridgeConfigured()) {
    const { status, json } = await bridgeRequest("POST", `/api/sessions/${session.bridgeSessionId}/${action}`).catch(() => ({ status: 502, json: null }));
    if (status >= 400) {
      return NextResponse.json({ ok: false, error: json?.error || `Bridge menolak aksi (HTTP ${status})` }, { status: 502 });
    }
    const bridgeStatus = json?.session?.status as string | undefined;
    const updated = await db.session.update({
      where: { id },
      data: {
        status: (bridgeStatus as never) || session.status,
        phoneNumber: json?.session?.me?.id?.split(":")[0]?.split("@")[0] || session.phoneNumber,
        qrCode: json?.session?.qrDataUrl || null,
      },
    });
    return NextResponse.json({ ok: true, session: publicSession(updated) });
  }

  // FONNTE: tidak ada proses yang perlu dijalankan; status mengikuti token.
  const hasToken = Boolean(session.fonnteToken || process.env.FONNTE_TOKEN);
  const nextStatus = action === "stop" ? "STOPPED" : hasToken ? "WORKING" : "STOPPED";
  const updated = await db.session.update({ where: { id }, data: { status: nextStatus as never } });
  return NextResponse.json({ ok: true, session: publicSession(updated) });
}
