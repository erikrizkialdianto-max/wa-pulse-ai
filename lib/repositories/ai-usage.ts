import { db } from "@/lib/db";

/**
 * Pencatat pemakaian AI per hari (/aiapp: peringatan kuota).
 * dayKey memakai tanggal Pacific karena kuota Gemini free tier
 * di-reset tengah malam Pacific. Angka adalah hitungan lokal dari
 * panggilan yang benar-benar kami buat — bukan telemetri Google.
 */

export function pacificDayKey(date = new Date()): string {
  return date.toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
}

export function geminiDailyLimit(): number {
  const fromEnv = Number(process.env.GEMINI_RPD_LIMIT ?? "");
  return Number.isFinite(fromEnv) && fromEnv > 0 ? Math.floor(fromEnv) : 500;
}

export function recordAiUsage(provider: string, model: string): Promise<unknown> {
  const dayKey = pacificDayKey();
  return db.aiUsageDaily
    .upsert({
      where: { dayKey_provider_model: { dayKey, provider, model } },
      create: { dayKey, provider, model, count: 1 },
      update: { count: { increment: 1 } },
    })
    .catch(() => null);
}

export async function getAiUsageToday() {
  const dayKey = pacificDayKey();
  const rows = await db.aiUsageDaily.findMany({ where: { dayKey } }).catch(() => []);
  const limit = geminiDailyLimit();
  return {
    dayKey,
    limit,
    models: rows.map((r) => {
      const percent = limit > 0 ? Math.min(100, Math.round((r.count / limit) * 100)) : 0;
      return {
        provider: r.provider,
        model: r.model,
        count: r.count,
        percent,
        status: percent >= 100 ? "exhausted" : percent >= 80 ? "warning" : "ok",
      };
    }),
  };
}
