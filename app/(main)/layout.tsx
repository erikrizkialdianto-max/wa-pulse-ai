import { Suspense } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { dashboardToken } from "@/lib/auth";
import { DashboardShell } from "@/components/layout/DashboardShell";

async function GuardedShell({ children }: { children: React.ReactNode }) {
  const token = (await cookies()).get("wa_token")?.value;
  if (!token || token !== dashboardToken()) {
    redirect("/login");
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
