import * as Sentry from "@sentry/nextjs";

// Error tracking lokal (GlitchTip kompatibel-Sentry) untuk server Node.
// DSN dari env NEXT_PUBLIC_SENTRY_DSN; kosong = SDK nonaktif (no-op).
const isProduction = process.env.NODE_ENV === "production";

Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  tracesSampleRate: isProduction ? 0.1 : 1.0,
  dataCollection: { userInfo: false, cookies: false, httpBodies: [] },
  integrations: [Sentry.consoleLoggingIntegration({ levels: ["warn", "error"] })],
  beforeSend(event) {
    // Jangan kirim badan request apa pun ke tracker eror lokal.
    if (event.request) {
      delete event.request.data;
      if (event.request.headers) {
        delete event.request.headers.cookie;
        delete event.request.headers.authorization;
      }
    }
    return event;
  },
  _experiments: { agentSetupComplete: true },
});
