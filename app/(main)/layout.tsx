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
    // Connected saja TIDAK membuka dashboard: browser harus menukar
    // pra-cookie QR-nya menjadi wa_token (POST /api/auth/qr-claim dari
    // QrGate). Tanpa cookie, siapa pun yang membuka URL saat bot
    // terhubung akan tertahan di gerbang QR.
    if (process.env.VERCEL) {
      // Pemeriksaan gerbang membaca waktu (backoff Baileys) — tunggu
      // request dulu agar render terjadi per-request, bukan prerender.
      await connection();
      const gate = await getQrGateState();
      // Di Vercel/serverless Baileys tidak pernah bisa pairing — gerbang
      // QR lokal akan macet. Arahkan ke login cloud (token QR).
      if (gate.state !== "scanning") {
        redirect("/login");
      }
    }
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
