import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { normalizeRecipient } from "@/lib/phone";
import { listGroupsWithSession, upsertGroup } from "@/lib/repositories/groups";
import { syncGroupHistory } from "@/lib/whatsapp/baileys-service";

export async function GET(req: Request) {
  const denied = await requireApiAuth(req);
  if (denied) return denied;
  const groups = await listGroupsWithSession();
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

  const group = await upsertGroup(parsed.data.sessionId, parsed.data.groupJid, {
    groupName: parsed.data.groupName,
    isAutoSummarize: parsed.data.isAutoSummarize,
    scheduleCron: parsed.data.scheduleCron,
    targetRecipient: normalizeRecipient(parsed.data.targetRecipient ?? null),
    customPrompt: parsed.data.customPrompt,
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
