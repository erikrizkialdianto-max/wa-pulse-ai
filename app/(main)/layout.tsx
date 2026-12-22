import { Suspense } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { dashboardToken } from "@/lib/auth";
import { getQrGateState } from "@/lib/qr-gate";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { QrGate } from "@/components/auth/QrGate";

async function GuardedShell({ children }: { children: React.ReactNode }) {
  const token = (await cookies()).get("wa_token")?.value;
  const passwordAuthed = token && token === dashboardToken();

  if (!passwordAuthed) {
    // Gerbang utama: QR WhatsApp tertaut = otomatis masuk dashboard.
    const gate = await getQrGateState();
    if (gate.state === "connected") {
      return <DashboardShell>{children}</DashboardShell>;
    }
    // Di Vercel/serverless Baileys tidak pernah bisa pairing — gerbang QR
    // akan macet selamanya. Arahkan langsung ke login password cloud.
    if (process.env.VERCEL && gate.state !== "scanning") {
      redirect("/login?password=1");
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
