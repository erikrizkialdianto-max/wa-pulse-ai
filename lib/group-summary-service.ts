import { db } from "@/lib/db";
import { todayStartFor } from "@/lib/today";
import { todayWib } from "@/lib/today";
import { summarizeGroup } from "@/lib/summarizer";

/**
 * GroupSummaryService (/aiapp: dashboard cepat tanpa memproses ribuan baris):
 * - Statistik grup dalam SATU query SQL (agregat di PostgreSQL, bukan Node).
 * - Digest = laporan periodik terakhir per grup (tabel SummaryReport),
 *   website tinggal mengambil 1 baris terbaru.
 * - Pencarian kata kunci memakai PostgreSQL Full-Text Search (GIN index
 *   pada to_tsvector('simple', content)) — tanpa panggilan LLM.
 */

export interface GroupStats {
  totalToday: number;
  totalAll: number;
  mediaToday: { image: number; video: number; audio: number; document: number };
  importantToday: number;
  topSenders: Array<{ name: string; count: number }>;
}

export async function getGroupStats(groupJid?: string, pairedAt?: Date | null, sessionId?: string | null): Promise<GroupStats> {
  // Batas hari ini untuk nomor aktif: tidak sebelum pairing nomor sekarang.
  const todayStart = todayStartFor(pairedAt ?? null);
  const rows = await db.$queryRawUnsafe<Array<Record<string, unknown>>>(
    `WITH scoped AS (
       SELECT "senderName", "messageType", "isImportant", timestamp
       FROM "MessageLog"
       WHERE ($1::text IS NULL OR "groupJid" = $1)
         AND ($3::text IS NULL OR "sessionId" = $3)
     ),
     today AS (
       SELECT * FROM scoped WHERE timestamp >= $2::timestamp
     ),
     media AS (
       SELECT
         count(*) FILTER (WHERE "messageType" = 'IMAGE')::int AS image,
         count(*) FILTER (WHERE "messageType" = 'VIDEO')::int AS video,
         count(*) FILTER (WHERE "messageType" = 'AUDIO')::int AS audio,
         count(*) FILTER (WHERE "messageType" = 'DOCUMENT')::int AS document
       FROM today
     ),
     top AS (
       SELECT "senderName" AS name, count(*)::int AS count
       FROM today GROUP BY "senderName" ORDER BY count DESC LIMIT 5
     )
     SELECT
       (SELECT count(*)::int FROM today) AS total_today,
       (SELECT count(*)::int FROM scoped) AS total_all,
       (SELECT count(*)::int FROM today WHERE "isImportant") AS important_today,
       (SELECT COALESCE(jsonb_agg(to_jsonb(t)), '[]'::jsonb) FROM top t) AS top_senders,
       (SELECT to_jsonb(m) FROM media m) AS media_today`,
    groupJid ?? null,
    todayStart.toISOString(),
    sessionId ?? null,
  );
  const r = rows[0] ?? {};
  const media = (r.media_today ?? {}) as Record<string, number>;
  return {
    totalToday: Number(r.total_today ?? 0),
    totalAll: Number(r.total_all ?? 0),
    mediaToday: {
      image: Number(media.image ?? 0),
      video: Number(media.video ?? 0),
      audio: Number(media.audio ?? 0),
      document: Number(media.document ?? 0),
    },
    importantToday: Number(r.important_today ?? 0),
    topSenders: (r.top_senders as Array<{ name: string; count: number }>) ?? [],
  };
}

export function listImportantMessages(groupJid?: string, take = 10, pairedAt?: Date | null, sessionId?: string | null) {
  return db.messageLog.findMany({
    where: {
      isImportant: true,
      timestamp: { gte: todayStartFor(pairedAt ?? null), lt: todayWib().end },
      ...(groupJid ? { groupJid } : {}),
      ...(sessionId ? { sessionId } : {}),
    },
    orderBy: { timestamp: "desc" },
    take,
    select: {
      id: true,
      senderName: true,
      content: true,
      messageType: true,
      timestamp: true,
      groupJid: true,
    },
  });
}

/** Digest (rangkuman) terakhir per grup — 1 baris, tanpa memproses chat mentah. */
export function getLatestDigest(groupConfigId: string) {
  return db.summaryReport.findFirst({
    where: { groupId: groupConfigId },
    orderBy: { createdAt: "desc" },
    include: { group: { select: { groupName: true, groupJid: true } } },
  });
}

/** Gabungan rolling: ringkasan periode sebelumnya + periode terkini. */
export function composeRollingDigest(previousMarkdown: string | null, currentMarkdown: string): string {
  if (!previousMarkdown?.trim()) return currentMarkdown;
  return `${previousMarkdown.trim()}\n\n--- Periode terbaru ---\n${currentMarkdown.trim()}`;
}

/**
 * Rolling digest: rangkum hanya pesan baru sejak digest terakhir
 * (kursor isSummarized/lastSummarizedAt di summarizeGroup), lalu
 * gabungkan dengan ringkasan sebelumnya secara deterministik.
 */
export async function runRollingDigest(groupConfigId: string) {
  const previous = await getLatestDigest(groupConfigId);
  const result = await summarizeGroup(groupConfigId, { send: false });
  const digest = composeRollingDigest(previous?.markdownSummary ?? null, result.report.markdownSummary);
  return { report: result.report, digest, previousDigest: previous?.markdownSummary ?? null };
}

export interface FtsHit {
  id: string;
  senderName: string;
  content: string;
  messageType: string;
  timestamp: Date;
  groupJid: string;
  rank: number;
}

/** Pencarian instan via FTS PostgreSQL (GIN), tanpa LLM. */
export async function searchMessagesFts(query: string, groupJid?: string, take = 20): Promise<FtsHit[]> {
  const q = query.trim();
  if (!q) return [];
  return db.$queryRawUnsafe<FtsHit[]>(
    `SELECT id, "senderName", content, "messageType", timestamp, "groupJid",
            ts_rank(to_tsvector('simple', content), plainto_tsquery('simple', $1)) AS rank
     FROM "MessageLog"
     WHERE ($2::text IS NULL OR "groupJid" = $2)
       AND (
         to_tsvector('simple', content) @@ plainto_tsquery('simple', $1)
         OR to_tsvector('simple', coalesce("aiVisionNote", '')) @@ plainto_tsquery('simple', $1)
       )
     ORDER BY rank DESC, timestamp DESC
     LIMIT $3`,
    q,
    groupJid ?? null,
    take,
  );
}
