import fs from "node:fs/promises";
import path from "node:path";
import { analyzeMediaWithVision } from "@/lib/ai";
import { db } from "@/lib/db";
import { downloadRemote } from "@/lib/storage";

/**
 * Backfill catatan teks media (/aiapp: gambar/audio/video/dokumen/voice
 * note diekstrak ke teks agar ringkasan kaya informasi). Memproses pesan
 * yang medianya tersimpan tetapi aiVisionNote-nya masih kosong, berurutan
 * dari yang terlama, dengan jeda antar-item agar tidak menghantam API.
 */

const EXT_MIME: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".mp4": "video/mp4",
  ".ogg": "audio/ogg",
  ".opus": "audio/ogg",
  ".m4a": "audio/mp4",
  ".mp3": "audio/mpeg",
  ".pdf": "application/pdf",
  ".txt": "text/plain",
};

function mimeForUrl(url: string, messageType?: string): string {
  const ext = path.extname(url.split("?")[0]).toLowerCase();
  if (ext === ".oggcodec") return "audio/ogg";
  const byExt = EXT_MIME[ext];
  if (byExt) return byExt;
  // Ekstensi tak dikenal: tebak dari tipe pesan Baileys.
  switch (messageType) {
    case "IMAGE":
      return "image/jpeg";
    case "AUDIO":
      return "audio/ogg";
    case "VIDEO":
      return "video/mp4";
    case "DOCUMENT":
      return "application/pdf";
    default:
      return "application/octet-stream";
  }
}

async function loadMediaBuffer(mediaUrl: string): Promise<Buffer> {
  if (mediaUrl.startsWith("/api/media/")) {
    const parts = mediaUrl.replace("/api/media/", "").split("/");
    const [sessionId, fileName] = parts;
    if (!sessionId || !fileName || fileName.includes("..")) {
      throw new Error("URL media lokal tidak valid");
    }
    return fs.readFile(path.join(process.cwd(), "data", "media", sessionId, fileName));
  }
  const { buffer } = await downloadRemote(mediaUrl);
  return buffer;
}

export async function backfillMediaNotes(limit = 30): Promise<{
  processed: number;
  enriched: number;
  failed: number;
}> {
  const messages = await db.messageLog.findMany({
    where: {
      mediaUrl: { not: null },
      OR: [{ aiVisionNote: null }, { aiVisionNote: "" }],
    },
    orderBy: { timestamp: "asc" },
    take: limit,
    select: { id: true, mediaUrl: true, messageType: true, content: true },
  });

  let enriched = 0;
  let failed = 0;
  for (const m of messages) {
    try {
      if (!m.mediaUrl) continue;
      const buffer = await loadMediaBuffer(m.mediaUrl);
      let note = (await analyzeMediaWithVision(buffer, mimeForUrl(m.mediaUrl, m.messageType))).trim();
      if (!note) {
        // Provider free-tier sering 429 sesaat: tunggu lalu coba sekali lagi.
        await new Promise((r) => setTimeout(r, 20000));
        note = (await analyzeMediaWithVision(buffer, mimeForUrl(m.mediaUrl, m.messageType))).trim();
      }
      if (!note) {
        failed++;
      } else {
        const isPlaceholder = m.content.startsWith("[media");
        await db.messageLog.update({
          where: { id: m.id },
          data: {
            aiVisionNote: note.slice(0, 4000),
            ...(isPlaceholder ? { content: note.slice(0, 2000) } : {}),
          },
        });
        enriched++;
      }
    } catch {
      failed++;
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
  return { processed: messages.length, enriched, failed };
}
