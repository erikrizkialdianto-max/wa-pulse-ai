-- CreateEnum
CREATE TYPE "SessionStatus" AS ENUM ('STARTING', 'SCAN_QR_CODE', 'WORKING', 'STOPPED', 'FAILED');

-- CreateEnum
CREATE TYPE "EngineType" AS ENUM ('BAILEYS', 'WEBJS');

-- CreateEnum
CREATE TYPE "MessageType" AS ENUM ('TEXT', 'IMAGE', 'VIDEO', 'ALBUM', 'AUDIO', 'DOCUMENT');

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phoneNumber" TEXT,
    "status" "SessionStatus" NOT NULL DEFAULT 'STOPPED',
    "engine" "EngineType" NOT NULL DEFAULT 'BAILEYS',
    "qrCode" TEXT,
    "webhookUrl" TEXT,
    "webhookEvents" TEXT[] DEFAULT ARRAY['message']::TEXT[],
    "apiKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GroupConfig" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "groupJid" TEXT NOT NULL,
    "groupName" TEXT NOT NULL,
    "isAutoSummarize" BOOLEAN NOT NULL DEFAULT false,
    "scheduleCron" TEXT NOT NULL DEFAULT '0 17 * * *',
    "targetRecipient" TEXT,
    "customPrompt" TEXT,
    "lastSummarizedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GroupConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MessageLog" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "groupConfigId" TEXT,
    "groupJid" TEXT NOT NULL,
    "senderNumber" TEXT NOT NULL,
    "senderName" TEXT NOT NULL,
    "messageType" "MessageType" NOT NULL DEFAULT 'TEXT',
    "content" TEXT NOT NULL,
    "mediaUrl" TEXT,
    "aiVisionNote" TEXT,
    "isSummarized" BOOLEAN NOT NULL DEFAULT false,
    "timestamp" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MessageLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SummaryReport" (
    "id" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "structuredData" JSONB NOT NULL,
    "markdownSummary" TEXT NOT NULL,
    "sentToWa" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SummaryReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "system_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "geminiApiKey" TEXT,
    "geminiModel" TEXT NOT NULL DEFAULT 'gemini-3.5-flash-lite',
    "enableVision" BOOLEAN NOT NULL DEFAULT true,
    "r2AccountId" TEXT,
    "r2AccessKey" TEXT,
    "r2SecretKey" TEXT,
    "r2BucketName" TEXT,
    "r2PublicUrl" TEXT,
    "mediaRetentionDays" INTEGER NOT NULL DEFAULT 7,
    "defaultSystemPrompt" TEXT NOT NULL,
    "rateLimitDelayMs" INTEGER NOT NULL DEFAULT 2000,
    "delayMinMs" INTEGER NOT NULL DEFAULT 1500,
    "delayMaxMs" INTEGER NOT NULL DEFAULT 3500,
    "maxMessagesPerHour" INTEGER NOT NULL DEFAULT 200,
    "autoReadMessages" BOOLEAN NOT NULL DEFAULT false,
    "autoRejectCalls" BOOLEAN NOT NULL DEFAULT true,
    "authStateBackend" TEXT NOT NULL DEFAULT 'folder',
    "apiKeyHash" TEXT,
    "globalWebhookUrl" TEXT,
    "webhookSecret" TEXT,
    "webhookEvents" TEXT[] DEFAULT ARRAY['message']::TEXT[],
    "summaryRecipient" TEXT,
    "summaryFormat" TEXT NOT NULL DEFAULT 'text-link',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "system_settings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Session_name_key" ON "Session"("name");

-- CreateIndex
CREATE UNIQUE INDEX "GroupConfig_sessionId_groupJid_key" ON "GroupConfig"("sessionId", "groupJid");

-- CreateIndex
CREATE INDEX "MessageLog_sessionId_groupJid_timestamp_idx" ON "MessageLog"("sessionId", "groupJid", "timestamp");

-- CreateIndex
CREATE INDEX "MessageLog_isSummarized_idx" ON "MessageLog"("isSummarized");

-- AddForeignKey
ALTER TABLE "GroupConfig" ADD CONSTRAINT "GroupConfig_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "Session"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MessageLog" ADD CONSTRAINT "MessageLog_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "Session"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MessageLog" ADD CONSTRAINT "MessageLog_groupConfigId_fkey" FOREIGN KEY ("groupConfigId") REFERENCES "GroupConfig"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SummaryReport" ADD CONSTRAINT "SummaryReport_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "GroupConfig"("id") ON DELETE CASCADE ON UPDATE CASCADE;
