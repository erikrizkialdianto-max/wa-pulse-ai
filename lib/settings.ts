import { db } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto";

export interface ResolvedSettings {
  geminiApiKey: string;
  geminiModel: string;
  aiProvider: string;
  openRouterApiKey: string;
  openRouterModel: string;
  aiBaseUrl: string;
  enableVision: boolean;
  r2AccountId: string;
  r2AccessKey: string;
  r2SecretKey: string;
  r2BucketName: string;
  r2PublicUrl: string;
  defaultSystemPrompt: string;
  delayMinMs: number;
  delayMaxMs: number;
  rateLimitDelayMs: number;
  messageRetentionDays: number;
}

export async function getSettings(): Promise<ResolvedSettings> {
  const row = await db.systemSetting.upsert({
    where: { id: 1 },
    update: {},
    create: {
      id: 1,
      defaultSystemPrompt:
        "Kelompokkan pesan dari pengirim yang sama dalam rentang 5 menit, ekstrak merek/tipe unit, tahun, lokasi/plat nomor, dan konversi harga singkatan menjadi format Rupiah yang jelas.",
    },
  });

  return {
    geminiApiKey: decryptSecret(row.geminiApiKey) || process.env.GEMINI_API_KEY || "",
    geminiModel: row.geminiModel || "gemini-3.5-flash-lite",
    aiProvider: row.aiProvider || "gemini",
    openRouterApiKey: decryptSecret(row.openRouterApiKey) || process.env.OPENROUTER_API_KEY || "",
    openRouterModel: row.openRouterModel || "openrouter/free",
    aiBaseUrl: row.aiBaseUrl || process.env.AI_BASE_URL || "",
    enableVision: row.enableVision,
    r2AccountId: row.r2AccountId || process.env.R2_ACCOUNT_ID || "",
    r2AccessKey: row.r2AccessKey || process.env.R2_ACCESS_KEY_ID || "",
    r2SecretKey: decryptSecret(row.r2SecretKey) || process.env.R2_SECRET_ACCESS_KEY || "",
    r2BucketName: row.r2BucketName || process.env.R2_BUCKET_NAME || "",
    r2PublicUrl: (row.r2PublicUrl || process.env.R2_PUBLIC_URL || "").replace(/\/$/, ""),
    defaultSystemPrompt: row.defaultSystemPrompt,
    delayMinMs: row.delayMinMs,
    delayMaxMs: row.delayMaxMs,
    rateLimitDelayMs: row.rateLimitDelayMs,
    messageRetentionDays: row.messageRetentionDays,
  };
}
