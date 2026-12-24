import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";

// Origin tracker eror (GlitchTip lokal) untuk CSP connect-src bila DSN terisi.
const sentryOrigin = (() => {
  try {
    return process.env.NEXT_PUBLIC_SENTRY_DSN
      ? new URL(process.env.NEXT_PUBLIC_SENTRY_DSN).origin
      : "";
  } catch {
    return "";
  }
})();

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // Baileys v7 (baileys-core) membaca aset WASM dari disk; bila dibundel
  // Turbopack/webpack asetnya berubah jadi URL web dan gagal dibaca
  // (QR pairing tidak pernah muncul). Muat langsung dari node_modules.
  serverExternalPackages: ["@whiskeysockets/baileys", "baileys-core", "baileys"],
  // Akses dev via 127.0.0.1: tanpa ini resource HMR dev terblokir dan
  // halaman bisa macet di skeleton loading.
  allowedDevOrigins: ["127.0.0.1"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          { key: "X-DNS-Prefetch-Control", value: "off" },
          {
            // CSP: script-src masih 'unsafe-inline' karena flight-data inline
            // bawaan Next.js; nonce per-request adalah peningkatan berikutnya.
            // Direktif lain (frame-ancestors, base-uri, form-action, object-src,
            // default-src 'self') sudah ketat dan tidak bergantung nonce.
            // 'unsafe-eval' hanya di development: React/Turbopack membutuhkannya
            // untuk debugging (console error eval() di overlay); produksi tidak.
            key: "Content-Security-Policy",
            value: [
              "default-src 'self'",
              process.env.NODE_ENV === "development"
                ? "script-src 'self' 'unsafe-inline' 'unsafe-eval'"
                : "script-src 'self' 'unsafe-inline'",
              "style-src 'self' 'unsafe-inline'",
              "img-src 'self' data: blob: https:",
              "font-src 'self' data:",
              `connect-src 'self'${sentryOrigin ? ` ${sentryOrigin}` : ""}`,
              "object-src 'none'",
              "base-uri 'self'",
              "form-action 'self'",
              "frame-ancestors 'none'",
            ].join("; "),
          },
        ],
      },
    ];
  },
};

export default withSentryConfig(nextConfig, {
  // Source maps hanya diunggah bila SENTRY_AUTH_TOKEN + org/project tersedia
  // (GlitchTip lokal umumnya tanpa unggahan sourcemap dari build ini).
  silent: true,
});
