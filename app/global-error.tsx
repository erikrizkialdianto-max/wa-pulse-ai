"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";

export default function GlobalError({
  error,
}: {
  error: Error & { digest?: string };
}) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="id">
      <body>
        <div style={{ fontFamily: "system-ui, sans-serif", padding: "2rem" }}>
          <h2>Terjadi kesalahan</h2>
          <p>Maaf, terjadi gangguan. Silakan muat ulang halaman atau coba lagi beberapa saat.</p>
        </div>
      </body>
    </html>
  );
}
