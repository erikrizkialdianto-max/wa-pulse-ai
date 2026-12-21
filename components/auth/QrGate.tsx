"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

interface QrStatus {
  state: "connected" | "scanning" | "offline";
  qrDataUrl: string | null;
  sessionName: string | null;
  phoneNumber: string | null;
}

export function QrGate() {
  const [status, setStatus] = useState<QrStatus | null>(null);

  useEffect(() => {
    let alive = true;
    const poll = async () => {
      try {
        const res = await fetch("/api/whatsapp/qr-status", { cache: "no-store" });
        const data = (await res.json()) as QrStatus;
        if (!alive) return;
        setStatus(data);
        if (data.state === "connected") {
          window.location.reload();
        }
      } catch {
        /* coba lagi pada polling berikutnya */
      }
    };
    poll();
    const t = setInterval(poll, 3000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border bg-card p-8 text-center shadow-xl">
        <div className="mx-auto mb-5 flex size-12 -skew-x-6 items-center justify-center rounded-xl bg-emerald-500 font-mono text-base font-black text-emerald-950">
          <span className="skew-x-6">WA</span>
        </div>
        <h1 className="font-display text-xl font-extrabold uppercase tracking-wide">Hubungkan WhatsApp</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          Login dashboard ini memakai tautan perangkat WhatsApp — tanpa kata sandi.
          Setelah terhubung, dashboard langsung terbuka otomatis.
        </p>

        <div className="mt-6 flex min-h-[280px] flex-col items-center justify-center">
          {status?.qrDataUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={status.qrDataUrl} alt="QR pairing WhatsApp" className="size-[260px] rounded-xl bg-white p-2.5" />
          ) : status?.state === "scanning" ? (
            <p className="font-mono text-sm tabular-nums text-muted-foreground">Menyiapkan QR…</p>
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">
                {status?.state === "offline"
                  ? "Bridge WhatsApp belum terhubung. Pastikan bot WA di laptop ini menyala, lalu muat ulang halaman."
                  : "Memeriksa status koneksi…"}
              </p>
              <a
                href="http://127.0.0.1:3100"
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
              >
                Buka Dashboard Bot WA (3100)
              </a>
            </div>
          )}
        </div>

        <ol className="mx-auto mt-6 max-w-xs list-decimal space-y-1 pl-5 text-left text-sm leading-relaxed text-muted-foreground">
          <li>Buka WhatsApp di HP nomor bot.</li>
          <li>Setelan → Perangkat Tertaut → Tautkan Perangkat.</li>
          <li>Pindai QR di atas sampai status berubah terhubung.</li>
        </ol>

        <p className="mt-6 text-xs text-muted-foreground">
          Alternatif:{" "}
          <Link href="/login" className="font-medium text-emerald-500 hover:underline">
            masuk dengan kata sandi admin
          </Link>
        </p>
      </div>
    </main>
  );
}
