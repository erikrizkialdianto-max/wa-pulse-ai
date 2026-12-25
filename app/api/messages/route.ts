import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { todayWib } from "@/lib/today";
import { cachedToday } from "@/lib/redis";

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

  const where: Record<string, unknown> = {};
  if (sessionId) where.sessionId = sessionId;
  if (groupJid) where.groupJid = groupJid;
  if (type === "MEDIA") where.messageType = { not: "TEXT" };
  else if (type) where.messageType = type;
  if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
    const start = new Date(`${date}T00:00:00+07:00`);
    where.timestamp = { gte: start, lt: new Date(start.getTime() + 86400000) };
  } else if (!q) {
    // Default pemantauan: hanya hari ini. Hari lama lewat parameter date / pencarian.
    const today = todayWib();
    where.timestamp = { gte: today.start, lt: today.end };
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
  const messages = !q && (!date || date === todayKey)
    ? await cachedToday(`messages:${todayKey}:${JSON.stringify([sessionId, groupJid, type, limit])}`, load)
    : await load();
  return NextResponse.json({ messages, todayKey });
}
