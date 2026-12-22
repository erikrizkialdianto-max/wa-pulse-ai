/**
 * Rate limiter in-memory proses tunggal (server lokal satu proses).
 * Cukup untuk menahan brute force login di satu instance; bila nanti
 * multi-instance, pindahkan ke Redis (key: login:<ip>).
 */
interface Window_ {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Window_>();

export function checkRateLimit(
  key: string,
  limit = 5,
  windowMs = 15 * 60 * 1000,
  now = Date.now(),
): { allowed: boolean; retryAfterSec: number } {
  const bucket = buckets.get(key);
  if (!bucket || now >= bucket.resetAt) return { allowed: true, retryAfterSec: 0 };
  if (bucket.count < limit) return { allowed: true, retryAfterSec: 0 };
  return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)) };
}

export function recordAttempt(key: string, windowMs = 15 * 60 * 1000, now = Date.now()): void {
  const bucket = buckets.get(key);
  if (!bucket || now >= bucket.resetAt) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }
  bucket.count++;
}

export function clearAttempts(key: string): void {
  buckets.delete(key);
}

export function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || req.headers.get("x-real-ip") || "local";
}
