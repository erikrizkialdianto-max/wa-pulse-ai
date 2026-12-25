import Redis from "ioredis";

/** Cache Redis opsional: bila REDIS_URL kosong/Redis mati, langsung baca database. */
const g = globalThis as unknown as { __waRedis?: Redis | null };

function client(): Redis | null {
  if (g.__waRedis === undefined) {
    const url = process.env.REDIS_URL;
    g.__waRedis = url ? new Redis(url, { maxRetriesPerRequest: 1, enableOfflineQueue: false }) : null;
    g.__waRedis?.on("error", () => {});
  }
  return g.__waRedis;
}

const VERSION_KEY = "wp:today:version";

/** Dipanggil setiap ada pesan hari ini yang disimpan: cache lama tidak dipakai lagi. */
export async function bumpTodayVersion(): Promise<void> {
  await client()?.incr(VERSION_KEY).catch(() => null);
}

export async function cachedToday<T>(key: string, load: () => Promise<T>, ttlSeconds = 30): Promise<T> {
  const redis = client();
  if (!redis) return load();
  let fullKey: string | null = null;
  try {
    fullKey = `wp:${(await redis.get(VERSION_KEY)) ?? "0"}:${key}`;
    const hit = await redis.get(fullKey);
    if (hit) return JSON.parse(hit) as T;
  } catch {
    /* Redis bermasalah: lanjut ke database */
  }
  const value = await load();
  if (fullKey) await redis.set(fullKey, JSON.stringify(value), "EX", ttlSeconds).catch(() => null);
  return value;
}
