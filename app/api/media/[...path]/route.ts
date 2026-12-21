import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";

const MIME: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif",
  mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm",
  ogg: "audio/ogg", opus: "audio/ogg", mp3: "audio/mpeg", wav: "audio/wav", m4a: "audio/mp4",
  pdf: "application/pdf",
};

export async function GET(req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const denied = await requireApiAuth(req);
  if (denied) return denied;
  const { path: parts } = await params;
  const root = path.resolve(process.cwd(), "data", "media");
  const filePath = path.resolve(root, ...parts);
  if (!filePath.startsWith(root + path.sep)) {
    return NextResponse.json({ ok: false, error: "path tidak valid" }, { status: 400 });
  }
  try {
    const data = await readFile(filePath);
    const ext = filePath.split(".").pop()?.toLowerCase() || "";
    return new NextResponse(data, {
      headers: { "Content-Type": MIME[ext] || "application/octet-stream", "Cache-Control": "private, max-age=3600" },
    });
  } catch {
    return NextResponse.json({ ok: false, error: "file tidak ditemukan" }, { status: 404 });
  }
}
