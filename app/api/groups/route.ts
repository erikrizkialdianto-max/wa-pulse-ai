import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { syncGroupHistory } from "@/lib/whatsapp/baileys-service";

export async function GET(req: Request) {
  const denied = await requireApiAuth(req);
  if (denied) return denied;
  const groups = await db.groupConfig.findMany({
    orderBy: { groupName: "asc" },
    include: {
      session: { select: { id: true, name: true, engine: true, status: true } },
      _count: { select: { messages: true, reports: true } },
    },
  });
  return NextResponse.json({ groups });
}

const createSchema = z.object({
  sessionId: z.string().min(1),
  groupJid: z.string().min(3),
  groupName: z.string().min(1).max(160),
  isAutoSummarize: z.boolean().optional(),
  scheduleCron: z.string().max(64).optional(),
  targetRecipient: z.string().max(64).optional(),
  customPrompt: z.string().max(4000).optional(),
});

export async function POST(req: Request) {
  const denied = await requireApiAuth(req);
  if (denied) return denied;
  const parsed = createSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, error: parsed.error.issues[0]?.message }, { status: 400 });

  const group = await db.groupConfig.upsert({
    where: { sessionId_groupJid: { sessionId: parsed.data.sessionId, groupJid: parsed.data.groupJid } },
    update: {
      groupName: parsed.data.groupName,
      isAutoSummarize: parsed.data.isAutoSummarize,
      scheduleCron: parsed.data.scheduleCron,
      targetRecipient: parsed.data.targetRecipient,
      customPrompt: parsed.data.customPrompt,
    },
    create: parsed.data,
  });

  // Grup baru diaktifkan: langsung sync riwayat pesan terbaru dari WhatsApp
  // (best-effort, di latar belakang agar tombol terasa instan).
  const sessionEngine = parsed.data.sessionId
    ? (await db.session.findUnique({ where: { id: parsed.data.sessionId }, select: { engine: true } }))?.engine
    : null;
  if (sessionEngine === "BAILEYS") {
    void syncGroupHistory(parsed.data.groupJid).then((n) => {
      if (n > 0) console.log(`[groups] permintaan sync riwayat ${parsed.data.groupName} terkirim (pesan hasil sync tersimpan otomatis saat masuk)`);
    });
  }

  return NextResponse.json({ ok: true, group }, { status: 201 });
}
