import crypto from "node:crypto";
import { db } from "@/lib/db";
import { sha256Hex } from "@/lib/crypto";
import { getQrGateState } from "@/lib/qr-gate";

export function dashboardToken(): string {
  const passwordHash = process.env.ADMIN_PASSWORD ? sha256Hex(process.env.ADMIN_PASSWORD) : "";
  return sha256Hex(`wa-pulse:${passwordHash}`);
}

function timingSafe(a: string, b: string) {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

function cookieValue(req: Request, name: string): string | null {
  const match = (req.headers.get("cookie") || "").match(new RegExp(`${name}=([^;]+)`));
  return match ? match[1] : null;
}

let qrCache: { at: number; connected: boolean } | null = null;

export async function isApiAuthorized(req: Request): Promise<boolean> {
  const cookie = cookieValue(req, "wa_token");
  if (cookie && timingSafe(cookie, dashboardToken())) return true;

  // Login QR: sesi bridge yang terhubung (WORKING) diterima sebagai bukti
  // login yang sama dengan gerbang di layout — agar dashboard tanpa cookie
  // password tetap bisa memuat data. Di cloud tanpa bridge, ini selalu
  // gagal (offline) sehingga tertutup secara default.
  const now = Date.now();
  if (!qrCache || now - qrCache.at > 5000) {
    const connected = (await getQrGateState()).state === "connected";
    qrCache = { at: now, connected };
  }
  if (qrCache.connected) return true;

  const apiKey = req.headers.get("x-api-key");
  if (apiKey) {
    if (process.env.API_KEY && timingSafe(apiKey, process.env.API_KEY)) return true;
    const setting = await db.systemSetting.findUnique({ where: { id: 1 }, select: { apiKeyHash: true } });
    if (setting?.apiKeyHash && timingSafe(sha256Hex(apiKey), setting.apiKeyHash)) return true;
  }
  return false;
}

export async function requireApiAuth(req: Request): Promise<Response | null> {
  if (await isApiAuthorized(req)) return null;
  return Response.json({ ok: false, error: "unauthorized" }, { status: 401 });
}

export function loginCookieHeader(): string {
  return `wa_token=${dashboardToken()}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${60 * 60 * 24 * 30}`;
}
