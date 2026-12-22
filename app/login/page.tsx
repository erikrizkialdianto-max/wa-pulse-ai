import { headers } from "next/headers";
import QRCode from "qrcode";
import { CloudQrLogin } from "@/components/auth/CloudQrLogin";
import { CloudQrRedeem } from "@/components/auth/CloudQrRedeem";
import { PasswordLogin } from "@/components/auth/PasswordLogin";
import { QrGate } from "@/components/auth/QrGate";
import { createCloudLoginToken } from "@/lib/cloud-qr";

export const instant = false;

/**
 * Lokal: login utama = QR pairing Baileys (tanpa kata sandi); formulir
 * password hanya lewat /login?password=1.
 * Cloud (Vercel): Baileys serverless tidak bisa pairing — QR login berisi
 * URL bertoken HMAC 5 menit (pindai kamera HP → langsung masuk), dengan
 * password sebagai alternatif.
 */
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ password?: string; qr?: string }>;
}) {
  const params = await searchParams;
  if (params.password) return <PasswordLogin />;

  if (process.env.VERCEL) {
    if (params.qr) return <CloudQrRedeem token={params.qr} />;
    const host = (await headers()).get("x-forwarded-host") || (await headers()).get("host") || "wa-pulse-ai.vercel.app";
    const token = createCloudLoginToken();
    const qrDataUrl = await QRCode.toDataURL(`https://${host}/login?qr=${token}`, {
      margin: 2,
      width: 880,
      errorCorrectionLevel: "M",
    });
    return <CloudQrLogin qrDataUrl={qrDataUrl} />;
  }

  return <QrGate />;
}
