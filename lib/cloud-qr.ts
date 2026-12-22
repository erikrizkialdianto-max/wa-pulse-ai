import crypto from "node:crypto";

/**
 * Token login QR khusus cloud (Vercel): QR pairing Baileys tidak bisa
 * berjalan di serverless, jadi QR di halaman login berisi URL
 * /login?qr=<token> bertanda tangan HMAC dengan masa berlaku singkat.
 * Siapa pun yang memindai QR yang tampil di halaman login dalam jendela
 * waktunya diarahkan masuk dashboard (setara keamanan melihat layar login
 * itu sendiri). Token bukan kredensial jangka panjang.
 */
const TTL_MS = 5 * 60 * 1000;

function signingSecret(): string {
  return process.env.CLOUD_QR_SECRET || process.env.ENCRYPTION_KEY || process.env.ADMIN_PASSWORD || "";
}

function sign(payloadB64: string): string {
  return crypto.createHmac("sha256", signingSecret()).update(payloadB64).digest("base64url");
}

export function createCloudLoginToken(now = Date.now()): string {
  // Payload kompak (epoch ms saja) agar QR tidak terlalu padat dibaca kamera.
  const payload = Buffer.from(String(now + TTL_MS)).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

export function verifyCloudLoginToken(token: string, now = Date.now()): boolean {
  const secret = signingSecret();
  if (!secret || !token) return false;

  const [payloadB64, signature, ...extra] = token.split(".");
  if (!payloadB64 || !signature || extra.length > 0) return false;

  const expected = sign(payloadB64);
  const given = Buffer.from(signature);
  const want = Buffer.from(expected);
  if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) return false;

  try {
    const exp = Number(Buffer.from(payloadB64, "base64url").toString("utf8"));
    return Number.isFinite(exp) && exp > now;
  } catch {
    return false;
  }
}
