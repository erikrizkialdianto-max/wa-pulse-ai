import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { sha256Hex } from "@/lib/crypto";
import { db } from "@/lib/db";

export async function POST(req: Request) {
  const denied = await requireApiAuth(req);
  if (denied) return denied;
  const plain = crypto.randomBytes(32).toString("hex");
  await db.systemSetting.upsert({
    where: { id: 1 },
    update: { apiKeyHash: sha256Hex(plain) },
    create: { id: 1, apiKeyHash: sha256Hex(plain), defaultSystemPrompt: "" },
  });
  return NextResponse.json({
    ok: true,
    apiKey: plain,
    warning: "Simpan sekarang — hanya hash-nya yang tersimpan dan tidak bisa ditampilkan lagi.",
  });
}
