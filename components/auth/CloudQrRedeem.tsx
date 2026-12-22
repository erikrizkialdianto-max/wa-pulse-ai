"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Menukar token QR cloud yang valid menjadi cookie sesi, lalu ke dashboard. */
export function CloudQrRedeem({ token }: { token: string }) {
  const router = useRouter();

  useEffect(() => {
    let alive = true;
    fetch("/api/auth/qr-login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    })
      .then(async (res) => {
        if (!alive) return;
        if (res.ok) {
          router.push("/overview");
          router.refresh();
        } else {
          router.replace("/login");
        }
      })
      .catch(() => {
        if (alive) router.replace("/login");
      });
    return () => { alive = false; };
  }, [router, token]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4">
      <p className="font-mono text-sm text-muted-foreground">Memproses QR login…</p>
    </main>
  );
}
