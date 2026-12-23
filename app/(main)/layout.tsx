import { Suspense } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { dashboardToken } from "@/lib/auth";
import { getQrGateState } from "@/lib/qr-gate";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { QrGate } from "@/components/auth/QrGate";

async function GuardedShell({ children }: { children: React.ReactNode }) {
  const token = (await cookies()).get("wa_token")?.value;
  // Cookie sesi hanya diterbitkan oleh penukar QR (cloud) — login password
  // admin sudah dihapus permanen; QR satu-satunya jalan masuk dashboard.
  const sessionAuthed = token && token === dashboardToken();

  if (!sessionAuthed) {
    // Pemeriksaan gerbang membaca waktu (backoff Baileys) — tunggu request
    // dulu agar render terjadi per-request, bukan saat prerender shell.
    await connection();
    // Gerbang utama: QR WhatsApp tertaut = otomatis masuk dashboard.
    const gate = await getQrGateState();
    if (gate.state === "connected") {
      return <DashboardShell>{children}</DashboardShell>;
    }
    // Di Vercel/serverless Baileys tidak pernah bisa pairing — gerbang QR
    // akan macet selamanya. Arahkan langsung ke login password cloud.
    if (process.env.VERCEL && gate.state !== "scanning") {
      redirect("/login");
    }
    // Login utama = QR (menunggu scan maupun belum terhubung sama-sama
    // menampilkan gerbang QR; password hanya alternatif dari dalam gerbang).
    return <QrGate />;
  }

  return <DashboardShell>{children}</DashboardShell>;
}

export default function MainLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<div className="min-h-screen bg-background" />}>
      <GuardedShell>{children}</GuardedShell>
    </Suspense>
  );
}
