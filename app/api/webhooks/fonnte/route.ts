import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { analyzeMediaWithVision } from "@/lib/ai";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { downloadRemote, storeMedia } from "@/lib/storage";

type FonntePayload = Record<string, unknown>;

function str(v: unknown): string {
  return typeof v === "string" ? v : v == null ? "" : String(v);
}

function parseTimestamp(raw: unknown): Date {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return new Date(raw > 1e12 ? raw : raw * 1000);
  }
  const asNumber = Number(raw);
  if (raw != null && String(raw).trim() !== "" && Number.isFinite(asNumber)) {
    return new Date(asNumber > 1e12 ? asNumber : asNumber * 1000);
  }
  const parsed = new Date(str(raw));
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}

function inferType(extension: string, url: string, content: string): "TEXT" | "IMAGE" | "VIDEO" | "AUDIO" | "DOCUMENT" {
  const ext = (extension || url.split("?")[0].split(".").pop() || "").toLowerCase();
  if (["jpg", "jpeg", "png", "webp", "gif"].includes(ext)) return "IMAGE";
  if (["mp4", "mov", "3gp", "mkv", "webm"].includes(ext)) return "VIDEO";
  if (["ogg", "opus", "mp3", "aac", "wav", "m4a"].includes(ext)) return "AUDIO";
  if (ext) return "DOCUMENT";
  return content ? "TEXT" : "TEXT";
}

async function findSession(deviceDigits: string) {
  const sessions = await db.session.findMany({ orderBy: { createdAt: "asc" } });
  if (deviceDigits) {
    const byPhone = sessions.find((s) => {
      const phone = (s.phoneNumber || "").replace(/\D/g, "");
      return phone && (phone.endsWith(deviceDigits) || deviceDigits.endsWith(phone));
    });
    if (byPhone) return byPhone;
  }
  return sessions.find((s) => s.engine === "FONNTE") ?? sessions[0] ?? null;
}

export async function POST(req: Request) {
  const secret = process.env.FONNTE_WEBHOOK_SECRET;
  if (secret) {
    const url = new URL(req.url);
    const given = url.searchParams.get("secret") || req.headers.get("x-webhook-secret") || "";
    if (given !== secret) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  const data = (await req.json().catch(() => null)) as FonntePayload | null;
  if (!data || typeof data !== "object") {
    return NextResponse.json({ ok: false, error: "Body JSON tidak valid" }, { status: 400 });
  }

  const deviceDigits = str(data.device).replace(/\D/g, "");
  const senderRaw = str(data.sender).trim();
  const member = str(data.member).trim();
  const groupJid =
    str(data.groupid || data.groupId || data.group_id).trim() ||
    (senderRaw.endsWith("@g.us") ? senderRaw : "");

  if (!groupJid) {
    return NextResponse.json({ ok: true, ignored: "bukan pesan grup" });
  }

  const senderNumber = member || senderRaw;
  const senderDigits = senderNumber.replace(/\D/g, "");
  if (deviceDigits && senderDigits && deviceDigits.endsWith(senderDigits)) {
    return NextResponse.json({ ok: true, ignored: "pesan dari perangkat sendiri" });
  }

  const session = await findSession(deviceDigits);
  if (!session) return NextResponse.json({ ok: false, error: "Sesi tidak ditemukan" }, { status: 404 });

  const content = str(data.message || data.text || "");
  const fileUrl = str(data.url || "");
  if (!content.trim() && !fileUrl) {
    return NextResponse.json({ ok: true, ignored: "pesan kosong" });
  }

  const timestamp = parseTimestamp(data.timestamp);
  const externalId =
    str(data.id || data.messageId || (data.key as { id?: unknown } | undefined)?.id) ||
    createHash("sha256").update(`${senderNumber}|${timestamp.toISOString()}|${content}|${fileUrl}`).digest("hex").slice(0, 64);

  const group = await db.groupConfig.upsert({
    where: { sessionId_groupJid: { sessionId: session.id, groupJid } },
    update: {},
    create: { sessionId: session.id, groupJid, groupName: groupJid },
  });

  let mediaUrl: string | null = null;
  let aiVisionNote: string | null = null;
  let finalContent = content;
  const messageType = inferType(str(data.extension), fileUrl, content);

  if (fileUrl) {
    try {
      const { buffer, mimeType } = await downloadRemote(fileUrl);
      const stored = await storeMedia({
        sessionId: session.id,
        fileName: `${externalId}.${(str(data.extension) || mimeType.split("/")[1] || "bin").replace(/[^a-z0-9]/gi, "")}`,
        buffer,
        mimeType,
      });
      mediaUrl = stored.url;
      const settings = await getSettings();
      if (settings.enableVision && settings.geminiApiKey && (messageType === "IMAGE" || messageType === "AUDIO" || messageType === "VIDEO")) {
        aiVisionNote = await analyzeMediaWithVision(buffer, mimeType).catch(() => null);
        if (aiVisionNote && !finalContent.trim()) finalContent = aiVisionNote;
      }
    } catch {
      mediaUrl = fileUrl;
    }
  }

  try {
    const created = await db.messageLog.create({
      data: {
        externalId,
        sessionId: session.id,
        groupConfigId: group.id,
        groupJid,
        senderNumber,
        senderName: str(data.name) || senderNumber,
        messageType,
        content: finalContent || `[${messageType.toLowerCase()}]`,
        mediaUrl,
        aiVisionNote,
        timestamp,
      },
    });
    return NextResponse.json({ ok: true, stored: true, id: created.id, type: messageType });
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") {
      return NextResponse.json({ ok: true, stored: false, duplicate: true });
    }
    throw e;
  }
}

export async function GET() {
  return NextResponse.json({ ok: true, service: "fonnte-webhook" });
}
