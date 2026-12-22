export function CloudQrLogin({ qrDataUrl }: { qrDataUrl: string }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border bg-card p-8 text-center shadow-xl">
        <div className="mx-auto mb-5 flex size-12 -skew-x-6 items-center justify-center rounded-xl bg-emerald-500 font-mono text-base font-black text-emerald-950">
          <span className="skew-x-6">WA</span>
        </div>
        <h1 className="font-display text-xl font-extrabold uppercase tracking-wide">Masuk Lewat QR</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          Pindai QR ini dengan kamera HP — dashboard langsung terbuka tanpa mengetik kata sandi.
          QR berlaku 5 menit; muat ulang halaman untuk QR baru.
        </p>

        <div className="mt-6 flex justify-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qrDataUrl} alt="QR login WA-Pulse" className="size-[300px] rounded-xl bg-white p-2.5 [image-rendering:pixelated]" />
        </div>

        <ol className="mx-auto mt-6 max-w-xs list-decimal space-y-1 pl-5 text-left text-sm leading-relaxed text-muted-foreground">
          <li>Arahkan kamera HP ke QR di atas.</li>
          <li>Ketuk tautan yang muncul — Anda langsung masuk dashboard.</li>
        </ol>

        <p className="mt-6 text-xs text-muted-foreground">
          Alternatif:{" "}
          <a href="/login?password=1" className="font-medium text-emerald-500 hover:underline">
            masuk dengan kata sandi admin
          </a>
        </p>
      </div>
    </main>
  );
}
