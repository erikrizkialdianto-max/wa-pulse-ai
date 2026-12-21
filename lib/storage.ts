import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSettings } from "@/lib/settings";

export interface StoredMedia {
  url: string;
  storage: "r2" | "local";
  key: string;
}

function r2Client(cfg: Awaited<ReturnType<typeof getSettings>>) {
  return new S3Client({
    region: "auto",
    endpoint: `https://${cfg.r2AccountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId: cfg.r2AccessKey, secretAccessKey: cfg.r2SecretKey },
  });
}

export function r2Configured(cfg: Awaited<ReturnType<typeof getSettings>>) {
  return Boolean(cfg.r2AccountId && cfg.r2AccessKey && cfg.r2SecretKey && cfg.r2BucketName);
}

/**
 * Simpan buffer media: ke Cloudflare R2 (S3-compatible) bila terkonfigurasi,
 * selain itu ke folder lokal data/media dan disajikan lewat /api/media.
 */
export async function storeMedia(params: {
  sessionId: string;
  fileName: string;
  buffer: Buffer;
  mimeType: string;
}): Promise<StoredMedia> {
  const cfg = await getSettings();
  const key = `${params.sessionId}/${params.fileName}`;

  if (r2Configured(cfg)) {
    await r2Client(cfg).send(
      new PutObjectCommand({
        Bucket: cfg.r2BucketName,
        Key: key,
        Body: params.buffer,
        ContentType: params.mimeType,
      }),
    );
    const url = cfg.r2PublicUrl ? `${cfg.r2PublicUrl}/${key}` : `https://${cfg.r2BucketName}.${cfg.r2AccountId}.r2.dev/${key}`;
    return { url, storage: "r2", key };
  }

  const dir = path.join(process.cwd(), "data", "media", params.sessionId);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, params.fileName), params.buffer);
  return { url: `/api/media/${params.sessionId}/${params.fileName}`, storage: "local", key };
}

export async function downloadRemote(url: string, maxBytes = 20 * 1024 * 1024): Promise<{ buffer: Buffer; mimeType: string }> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Gagal mengunduh lampiran (${res.status})`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > maxBytes) throw new Error(`Lampiran melebihi ${Math.round(maxBytes / 1024 / 1024)} MB`);
  return { buffer: buf, mimeType: res.headers.get("content-type")?.split(";")[0] || "application/octet-stream" };
}

export async function testR2Upload(): Promise<string> {
  const cfg = await getSettings();
  if (!r2Configured(cfg)) throw new Error("Konfigurasi R2 belum lengkap (Account ID, Access Key, Secret, Bucket).");
  const key = `test-${Date.now()}.txt`;
  await r2Client(cfg).send(
    new PutObjectCommand({ Bucket: cfg.r2BucketName, Key: key, Body: "wa-pulse-ai r2 test", ContentType: "text/plain" }),
  );
  return key;
}
