import { NextResponse } from "next/server";
import { cachedToday } from "@/lib/redis";
import { todayWib } from "@/lib/today";
import { requireApiAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { getGroupStats, getLatestDigest, listImportantMessages } from "@/lib/group-summary-service";
import { getActiveBaileysSession, getBaileysPairedAt } from "@/lib/repositories/sessions";
import { getLiveGroupNameMap } from "@/lib/whatsapp/baileys-service";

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
  const active = await getActiveBaileysSession().catch(() => null);
  const pairedAt = active?.pairedAt ?? (await getBaileysPairedAt());
  const [stats, important, groups] = await Promise.all([
    cachedToday(`stats:${day}:${active?.id ?? "-"}:${pairedAt?.toISOString() ?? "-"}:${groupJid ?? "all"}`, () => getGroupStats(groupJid, pairedAt, active?.id ?? null)).catch(() => null),
    listImportantMessages(groupJid, 10, pairedAt, active?.id ?? null).catch(() => []),
    db.groupConfig.findMany({
      where: active ? { sessionId: active.id, isMonitored: true } : { isMonitored: true },
      select: { id: true, groupName: true, groupJid: true },
      orderBy: { groupName: "asc" },
    }),
  ]);

  // Sama seperti /api/groups: query di atas sudah terbatas sesi aktif +
  // terpantau; peta live hanya untuk menimpa nama JID mentah (tanpa
  // menyaring — daftar live sesaat bisa parsial setelah reconnect).
  const live = await getLiveGroupNameMap().catch(() => null);
  const visibleGroups = groups;
  const digests = await Promise.all(
    visibleGroups.map(async (g) => ({
      groupId: g.id,
      groupName:
        String(g.groupName).endsWith("@g.us") && live?.get(g.groupJid)
          ? (live.get(g.groupJid) as string)
          : g.groupName,
      groupJid: g.groupJid,
      digest: await getLatestDigest(g.id).catch(() => null),
    })),
  );

  return NextResponse.json({ ok: true, stats, important, digests });
}
