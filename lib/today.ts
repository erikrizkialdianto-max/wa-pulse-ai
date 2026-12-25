/** Rentang hari ini WIB: 00.00 (inklusif) sampai 24.00 (eksklusif). */
export function todayWib(now = new Date()) {
  const key = now.toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
  const start = new Date(`${key}T00:00:00+07:00`);
  return { key, start, end: new Date(start.getTime() + 86_400_000) };
}
