import { NextResponse } from "next/server";
import { cachedToday } from "@/lib/redis";
import { todayWib } from "@/lib/today";
import { requireApiAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { getGroupStats, getLatestDigest, listImportantMessages } from "@/lib/group-summary-service";
import { getBaileysPairedAt } from "@/lib/repositories/sessions";

/**
 * Statistik cepat dashboard (/aiapp): 1 query SQL agregat + digest
 * terakhir per grup + pesan penting terbaru. Di-cache di
 * Redis; klien me-refresh dengan SWR tiap 10 detik.
 */
export async function GET(req: Request) {
  const denied = await requireApiAuth(req);
  if (denied) return denied;

  const groupJid = new URL(req.url).searchParams.get("groupJid") || undefined;
  const day = todayWib().key;
  const pairedAt = await getBaileysPairedAt();
  const [stats, important, groups] = await Promise.all([
    cachedToday(`stats:${day}:${pairedAt?.toISOString() ?? "-"}:${groupJid ?? "all"}`, () => getGroupStats(groupJid, pairedAt)).catch(() => null),
    listImportantMessages(groupJid, 10, pairedAt).catch(() => []),
    db.groupConfig.findMany({
      select: { id: true, groupName: true, groupJid: true },
      orderBy: { groupName: "asc" },
    }),
  ]);

  const digests = await Promise.all(
    groups.map(async (g) => ({
      groupId: g.id,
      groupName: g.groupName,
      groupJid: g.groupJid,
      digest: await getLatestDigest(g.id).catch(() => null),
    })),
  );

  return NextResponse.json({ ok: true, stats, important, digests });
}
