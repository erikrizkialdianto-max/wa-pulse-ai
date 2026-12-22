/**
 * Pilar 1 — Environment parity & startup check (fail-fast).
 *
 * Memvalidasi variabel lingkungan wajib saat server pertama kali menyala.
 * Di production, variabel wajib yang kosong membuat aplikasi GAGAL booting
 * (lebih baik gagal jelas di awal daripada error samar di tengah jalan).
 * Di development, hanya diperingatkan keras agar alur lokal tidak terhenti.
 */
// ENCRYPTION_KEY tidak wajib: lib/crypto jatuh ke ADMIN_PASSWORD bila
// kosong — karena itu ia hanya direkomendasikan, bukan syarat boot.
const REQUIRED = ["DATABASE_URL", "ADMIN_PASSWORD"] as const;
const RECOMMENDED = ["API_KEY", "ENCRYPTION_KEY"] as const;

export function validateServerEnv(): { missing: string[]; warnings: string[] } {
  const missing = REQUIRED.filter((key) => !process.env[key]?.trim());
  const warnings = RECOMMENDED.filter((key) => !process.env[key]?.trim()).map(
    (key) => `${key} kosong — API key statis nonaktif (login QR/password tetap jalan).`,
  );
  if (!process.env.OPENROUTER_API_KEY && !process.env.GEMINI_API_KEY) {
    warnings.push("OPENROUTER_API_KEY/GEMINI_API_KEY kosong — fitur AI summarizer tidak akan bekerja sampai salah satunya diisi.");
  }

  if (missing.length > 0) {
    const message = `[env] Variabel wajib belum diatur: ${missing.join(", ")}. Lihat .env.example.`;
    if (process.env.NODE_ENV === "production") {
      throw new Error(message);
    }
    console.error(message);
  }
  for (const warning of warnings) console.warn(`[env] ${warning}`);

  return { missing: [...missing], warnings };
}
