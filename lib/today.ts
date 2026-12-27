/** Rentang hari ini WIB: 00.00 (inklusif) sampai 24.00 (eksklusif). */
export function todayWib(now = new Date()) {
  const key = now.toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
  const start = new Date(`${key}T00:00:00+07:00`);
  return { key, start, end: new Date(start.getTime() + 86_400_000) };
}

/**
 * Awal tampilan hari ini untuk nomor bot aktif: tidak sebelum awal hari
 * pairing nomor sekarang (pairedAt disimpan sebagai 00.00 WIB hari
 * pairing). Isolasi utama antar nomor adalah sessionId; pairedAt
 * menjaga sesi warisan yang pernah dipakai berganti nomor.
 */
export function todayStartFor(pairedAt: Date | null | undefined, now = new Date()): Date {
  const start = todayWib(now).start;
  return pairedAt && pairedAt > start ? pairedAt : start;
}
