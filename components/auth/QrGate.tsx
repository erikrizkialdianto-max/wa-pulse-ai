"use client";

import { useEffect, useRef, useState } from "react";

interface QrStatus {
  state: "connected" | "scanning" | "offline";
  qrDataUrl: string | null;
  sessionName: string | null;
  phoneNumber: string | null;
}

export function QrGate() {
  const [status, setStatus] = useState<QrStatus | null>(null);
  const [claimFailed, setClaimFailed] = useState(false);
  const claimTried = useRef(false);

  useEffect(() => {
    let alive = true;
    const poll = async () => {
      try {
        const res = await fetch("/api/whatsapp/qr-status", { cache: "no-store" });
        const data = (await res.json()) as QrStatus;
        if (!alive) return;
        setStatus(data);
        if (data.state === "connected" && !claimTried.current) {
          claimTried.current = true;
          // Cookie wa_token hanya untuk browser yang memegang pra-cookie
          // dari sebelum scan (diterbitkan endpoint qr-status saat QR
          // tampil). Berhasil: langsung ke overview dengan sesi browser ini.
          const claim = await fetch("/api/auth/qr-claim", {
            method: "POST",
            credentials: "same-origin",
          }).catch(() => null);
          if (!alive) return;
          if (claim?.ok) {
            window.location.href = "/overview";
          } else {
            setClaimFailed(true);
          }
        }
      } catch {
        /* coba lagi pada polling berikutnya */
      }
    };
    poll();
    const t = setInterval(poll, 1000);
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
          {claimFailed ? (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">
                Browser ini tidak memulai sesi QR yang terhubung, jadi akses ditolak.
                Putuskan sesi WhatsApp lalu pindai QR baru dari halaman ini.
              </p>
              <button
                type="button"
                onClick={async () => {
                  await fetch("/api/auth/logout", { method: "POST" }).catch(() => null);
                  window.location.reload();
                }}
                className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
              >
                Putuskan Sesi & Mulai QR Baru
              </button>
            </div>
          ) : status?.qrDataUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={status.qrDataUrl} alt="QR pairing WhatsApp" className="size-[260px] rounded-xl bg-white p-2.5" />
          ) : status?.state === "scanning" ? (
            <p className="font-mono text-sm tabular-nums text-muted-foreground">Menyiapkan QR…</p>
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">
                {status?.state === "offline"
                  ? "Menyiapkan koneksi WhatsApp internal… QR pairing akan muncul otomatis di sini."
                  : "Memeriksa status koneksi…"}
              </p>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
              >
                Muat Ulang
              </button>
            </div>
          )}
        </div>

        <ol className="mx-auto mt-6 max-w-xs list-decimal space-y-1 pl-5 text-left text-sm leading-relaxed text-muted-foreground">
          <li>Buka WhatsApp di HP nomor bot.</li>
          <li>Setelan → Perangkat Tertaut → Tautkan Perangkat.</li>
          <li>Pindai QR di atas sampai status berubah terhubung.</li>
        </ol>

        <p className="mt-6 text-xs text-muted-foreground">Satu-satunya cara masuk: pindai QR dengan WhatsApp nomor bot.</p>
      </div>
    </main>
  );
}
