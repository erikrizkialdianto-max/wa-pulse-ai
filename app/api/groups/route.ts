import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { normalizeRecipient } from "@/lib/phone";
import { listGroupsWithSession, upsertGroup } from "@/lib/repositories/groups";
import { getLiveGroupNameMap, syncGroupHistory } from "@/lib/whatsapp/baileys-service";
import { getActiveBaileysSession } from "@/lib/repositories/sessions";

export async function GET(req: Request) {
  const denied = await requireApiAuth(req);
  if (denied) return denied;
  const groups = await listGroupsWithSession();
  // Isolasi per nomor: bila soket terhubung, hanya grup nomor aktif yang
  // ditampilkan, dengan nama asli dari WhatsApp (bukan JID mentah).
  // Konfigurasi nomor sebelumnya tetap di DB dan muncul lagi bila
  // nomor itu yang aktif. Soket offline: tampilkan semua seperti biasa.
  const live = await getLiveGroupNameMap();
  const active = await getActiveBaileysSession().catch(() => null);
  // Monitoring hanya menampilkan grup yang aktif dipantau pengguna;
  // temuan otomatis (isMonitored=false) tetap tersimpan isinya, tapi
  // tidak muncul di daftar monitoring sampai diaktifkan.
  const ownSession = (active ? groups.filter((g) => g.sessionId === active.id || g.session.engine !== "BAILEYS") : groups)
    .filter((g) => g.session.engine !== "BAILEYS" || g.isMonitored);
  const visible = !live
    ? ownSession
    : ownSession
        .filter((g) => g.session.engine !== "BAILEYS" || live.has(g.groupJid))
        .map((g) =>
          String(g.groupName).endsWith("@g.us") && live.get(g.groupJid)
            ? { ...g, groupName: live.get(g.groupJid) as string }
            : g,
        );
  return NextResponse.json({ groups: visible });
}

const createSchema = z.object({
  sessionId: z.string().min(1),
  groupJid: z.string().min(3),
  groupName: z.string().min(1).max(160),
  isMonitored: z.boolean().optional(),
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
    isMonitored: parsed.data.isMonitored ?? true,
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
