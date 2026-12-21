import { QrGate } from "@/components/auth/QrGate";
import { PasswordLogin } from "@/components/auth/PasswordLogin";

export const instant = false;

/**
 * Login utama = QR WhatsApp (tanpa kata sandi). Formulir password hanya
 * tampil bila dibuka eksplisit lewat /login?password=1 (tautan alternatif
 * di gerbang QR), bukan sebagai halaman login bawaan.
 */
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ password?: string }>;
}) {
  const params = await searchParams;
  if (params.password) return <PasswordLogin />;
  return <QrGate />;
}
