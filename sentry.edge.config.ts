import * as Sentry from "@sentry/nextjs";

// Konfigurasi edge runtime — sama dengan server (DSN dari env yang sama).
const isProduction = process.env.NODE_ENV === "production";

Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  tracesSampleRate: isProduction ? 0.1 : 1.0,
  dataCollection: { userInfo: false, cookies: false, httpBodies: [] },
  integrations: [Sentry.consoleLoggingIntegration({ levels: ["warn", "error"] })],
});
