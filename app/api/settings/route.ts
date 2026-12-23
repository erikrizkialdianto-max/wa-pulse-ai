import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { encryptSecret, maskSecret } from "@/lib/crypto";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";

const updateSchema = z.object({
  geminiApiKey: z.string().optional(),
  geminiModel: z.string().optional(),
  aiProvider: z.enum(["gemini", "openrouter"]).optional(),
  openRouterApiKey: z.string().optional(),
  openRouterModel: z.string().optional(),
  aiBaseUrl: z.string().nullable().optional(),
  enableVision: z.boolean().optional(),
  r2AccountId: z.string().nullable().optional(),
  r2AccessKey: z.string().nullable().optional(),
  r2SecretKey: z.string().optional(),
  r2BucketName: z.string().nullable().optional(),
  r2PublicUrl: z.string().nullable().optional(),
  mediaRetentionDays: z.number().int().min(1).max(365).optional(),
  messageRetentionDays: z.number().int().min(0).max(3650).optional(),
  defaultSystemPrompt: z.string().optional(),
  delayMinMs: z.number().int().min(0).max(60000).optional(),
  delayMaxMs: z.number().int().min(0).max(120000).optional(),
  rateLimitDelayMs: z.number().int().min(0).optional(),
  maxMessagesPerHour: z.number().int().min(1).max(100000).optional(),
  autoReadMessages: z.boolean().optional(),
  autoRejectCalls: z.boolean().optional(),
  authStateBackend: z.string().optional(),
  globalWebhookUrl: z.string().nullable().optional(),
  webhookSecret: z.string().optional(),
  webhookEvents: z.array(z.string()).optional(),
  summaryRecipient: z.string().nullable().optional(),
  summaryFormat: z.string().optional(),
});

function isMasked(v: string) {
  return v.startsWith("••••");
}

export async function GET(req: Request) {
  const denied = await requireApiAuth(req);
  if (denied) return denied;
  const row = await db.systemSetting.upsert({ where: { id: 1 }, update: {}, create: { id: 1, defaultSystemPrompt: "" } });
  const resolved = await getSettings();
  return NextResponse.json({
    ok: true,
    settings: {
      geminiApiKey: maskSecret(row.geminiApiKey || resolved.geminiApiKey),
      hasGeminiKey: Boolean(resolved.geminiApiKey),
      geminiModel: row.geminiModel,
      aiProvider: row.aiProvider,
      openRouterApiKey: maskSecret(row.openRouterApiKey || resolved.openRouterApiKey),
      hasOpenRouterKey: Boolean(resolved.openRouterApiKey),
      openRouterModel: row.openRouterModel,
      aiBaseUrl: row.aiBaseUrl ?? "",
      enableVision: row.enableVision,
      r2AccountId: row.r2AccountId,
      r2AccessKey: row.r2AccessKey,
      r2SecretKey: maskSecret(row.r2SecretKey || resolved.r2SecretKey),
      hasR2Secret: Boolean(resolved.r2SecretKey),
      r2BucketName: row.r2BucketName,
      r2PublicUrl: row.r2PublicUrl,
      mediaRetentionDays: row.mediaRetentionDays,
      messageRetentionDays: row.messageRetentionDays,
      defaultSystemPrompt: row.defaultSystemPrompt,
      delayMinMs: row.delayMinMs,
      delayMaxMs: row.delayMaxMs,
      rateLimitDelayMs: row.rateLimitDelayMs,
      maxMessagesPerHour: row.maxMessagesPerHour,
      autoReadMessages: row.autoReadMessages,
      autoRejectCalls: row.autoRejectCalls,
      authStateBackend: row.authStateBackend,
      hasApiKey: Boolean(row.apiKeyHash),
      globalWebhookUrl: row.globalWebhookUrl,
      webhookSecret: maskSecret(row.webhookSecret),
      webhookEvents: row.webhookEvents,
      summaryRecipient: row.summaryRecipient,
      summaryFormat: row.summaryFormat,
      fonnteTokenConfigured: Boolean(process.env.FONNTE_TOKEN),
    },
  });
}

export async function PUT(req: Request) {
  const denied = await requireApiAuth(req);
  if (denied) return denied;
  const parsed = updateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, error: parsed.error.issues[0]?.message }, { status: 400 });

  const data = parsed.data as Record<string, unknown>;
  for (const field of ["geminiApiKey", "openRouterApiKey", "r2SecretKey", "webhookSecret"] as const) {
    const value = data[field];
    if (typeof value === "string" && value.length > 0 && !isMasked(value)) {
      data[field] = encryptSecret(value);
    } else {
      delete data[field];
    }
  }

  const updated = await db.systemSetting.upsert({
    where: { id: 1 },
    update: data as never,
    create: { id: 1, defaultSystemPrompt: "", ...(data as Record<string, unknown>) },
  });
  return NextResponse.json({ ok: true, id: updated.id });
}
