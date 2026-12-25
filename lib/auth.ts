import crypto from "node:crypto";
import { db } from "@/lib/db";
import { sha256Hex } from "@/lib/crypto";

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

export async function isApiAuthorized(req: Request): Promise<boolean> {
  const cookie = cookieValue(req, "wa_token");
  if (cookie && timingSafe(cookie, dashboardToken())) return true;

  // Bot berstatus connected BUKAN bukti login API: cookie wa_token hanya
  // diterbitkan ke browser pemulai sesi QR (POST /api/auth/qr-claim).
  // Tanpa itu, siapa pun yang bisa membuka URL bisa membaca isi chat
  // grup lewat API begitu bot terhubung.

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
