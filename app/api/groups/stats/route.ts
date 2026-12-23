import { NextResponse } from "next/server";
import { unstable_cache } from "next/cache";
import { requireApiAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { getGroupStats, getLatestDigest, listImportantMessages } from "@/lib/group-summary-service";

/**
 * Statistik cepat dashboard (/aiapp): 1 query SQL agregat + digest
 * terakhir per grup + pesan penting terbaru. Di-cache 10 detik di
 * server; klien me-refresh dengan SWR tiap 10 detik.
 */
const getCachedStats = unstable_cache(
  async (groupJid: string | undefined) => getGroupStats(groupJid),
  ["group-stats"],
  { revalidate: 10 },
);

export async function GET(req: Request) {
  const denied = await requireApiAuth(req);
  if (denied) return denied;

  const groupJid = new URL(req.url).searchParams.get("groupJid") || undefined;
  const [stats, important, groups] = await Promise.all([
    getCachedStats(groupJid).catch(() => null),
    listImportantMessages(groupJid, 10).catch(() => []),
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
