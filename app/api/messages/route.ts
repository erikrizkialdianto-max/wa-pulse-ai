import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { todayStartFor, todayWib } from "@/lib/today";
import { cachedToday } from "@/lib/redis";
import { getActiveBaileysSession, getBaileysPairedAt } from "@/lib/repositories/sessions";

export async function GET(req: Request) {
  const denied = await requireApiAuth(req);
  if (denied) return denied;
  const url = new URL(req.url);
  const sessionId = url.searchParams.get("sessionId") || undefined;
  const groupJid = url.searchParams.get("groupJid") || undefined;
  const date = url.searchParams.get("date") || undefined;
  const q = url.searchParams.get("q") || undefined;
  const type = url.searchParams.get("type") || undefined;
  const limit = Math.min(200, Math.max(1, parseInt(url.searchParams.get("limit") || "100", 10) || 100));
  // Jendela hari untuk tampilan default (Live Logs meminta 2 hari agar
  // backlog sync-history kemarin ikut terlihat; dashboard tetap 1 hari).
  const days = Math.min(7, Math.max(1, parseInt(url.searchParams.get("days") || "1", 10) || 1));

  const where: Record<string, unknown> = {};
  // Isolasi per nomor: tampilan default membaca dari sesi nomor aktif
  // saja. Pencarian teks (q) adalah pengambilan arsip sadar — tidak
  // dibatasi sesi; parameter sessionId eksplisit selalu dihormati.
  const active = sessionId ? null : await getActiveBaileysSession().catch(() => null);
  if (sessionId) where.sessionId = sessionId;
  else if (active && !q) where.sessionId = active.id;
  if (groupJid) where.groupJid = groupJid;
  if (type === "MEDIA") where.messageType = { not: "TEXT" };
  else if (type) where.messageType = type;
  // Isolasi per nomor: tampilan hari ini hanya sejak pairing nomor aktif.
  const pairedAt = active?.pairedAt ?? (await getBaileysPairedAt());
  if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
    const start = new Date(`${date}T00:00:00+07:00`);
    const boundedStart = date === todayWib().key ? todayStartFor(pairedAt) : start;
    where.timestamp = { gte: boundedStart, lt: new Date(start.getTime() + 86400000) };
  } else if (!q) {
    // Default pemantauan: hari ini (sejak nomor aktif pairing); dengan
    // days>1 jendela diperluas ke hari-hari sebelumnya — isolasi antar
    // nomor tetap dari sessionId, jadi batas pairedAt hanya untuk
    // jendela 1 hari (menjaga sesi warisan yang pernah berganti nomor).
    const today = todayWib();
    const windowStart = new Date(today.start.getTime() - (days - 1) * 86_400_000);
    where.timestamp = {
      gte: days === 1 ? todayStartFor(pairedAt) : windowStart,
      lt: today.end,
    };
  }
  if (q) {
    where.OR = [
      { content: { contains: q, mode: "insensitive" } },
      { senderName: { contains: q, mode: "insensitive" } },
      { senderNumber: { contains: q } },
    ];
  }

  const load = () => db.messageLog.findMany({
    where: where as never,
    orderBy: { timestamp: "desc" },
    take: limit,
    include: { session: { select: { id: true, name: true } } },
  });
  const todayKey = todayWib().key;
  // Cache hanya untuk tampilan hari ini tanpa pencarian.
  const messages = !q && days === 1 && (!date || date === todayKey)
    ? await cachedToday(`messages:${todayKey}:${active?.id ?? "-"}:${pairedAt?.toISOString() ?? "-"}:${JSON.stringify([sessionId, groupJid, type, limit])}`, load)
    : await load();
  return NextResponse.json({ messages, todayKey });
}
