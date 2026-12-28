import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { summarizeGroup } from "@/lib/summarizer";

const schema = z.object({
  groupConfigId: z.string().min(1),
  send: z.boolean().optional(),
  // async=true (tombol Summarize Now): pekerjaan berjalan di latar dan
  // UI mem-poll daftar laporan — tombol tidak menggantung menunggu AI.
  async: z.boolean().optional(),
});

export async function POST(req: Request) {
  const denied = await requireApiAuth(req);
  if (denied) return denied;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, error: "groupConfigId wajib diisi" }, { status: 400 });

  const send = parsed.data.send ?? false;

  if (parsed.data.async && !send) {
    // Gagal cepat bila memang tidak ada pesan baru (tanpa menunggu AI).
    const group = await db.groupConfig.findUnique({ where: { id: parsed.data.groupConfigId } }).catch(() => null);
    if (!group) return NextResponse.json({ ok: false, error: "Grup tidak ditemukan." }, { status: 404 });
    const pending = await db.messageLog
      .count({ where: { sessionId: group.sessionId, groupJid: group.groupJid, isSummarized: false } })
      .catch(() => 0);
    if (!pending) {
      return NextResponse.json({ ok: false, error: "Tidak ada pesan baru yang belum dirangkum pada grup ini." }, { status: 400 });
    }
    void summarizeGroup(parsed.data.groupConfigId, { send: false })
      .then((r) => console.log(`[summarize] latar selesai grup=${parsed.data.groupConfigId} laporan=${r.report?.id ?? "-"}`))
      .catch((e) => console.warn("[summarize] latar gagal:", e instanceof Error ? e.message : e));
    return NextResponse.json({ ok: true, accepted: true }, { status: 202 });
  }

  try {
    // Sinkron: dipakai alur Review Hasil / Simpan & Kirim yang butuh id laporan.
    const result = await summarizeGroup(parsed.data.groupConfigId, { send });
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Gagal merangkum" }, { status: 400 });
  }
}
