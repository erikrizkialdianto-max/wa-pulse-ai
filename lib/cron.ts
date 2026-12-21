import { db } from "@/lib/db";

export function jakartaStartOfDay(date = new Date()): Date {
  const day = date.toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
  return new Date(`${day}T00:00:00+07:00`);
}

export function jakartaParts(date = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Jakarta",
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", weekday: "short", hour12: false,
    }).formatToParts(date).map((p) => [p.type, p.value]),
  );
  const dowMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    minute: Number(parts.minute),
    hour: Number(parts.hour),
    dayOfMonth: Number(parts.day),
    month: Number(parts.month),
    dayOfWeek: dowMap[parts.weekday] ?? 0,
  };
}

function matchField(field: string, value: number): boolean {
  return field.split(",").some((part) => {
    const [range, stepRaw] = part.split("/");
    const step = stepRaw ? parseInt(stepRaw, 10) : 1;
    if (range === "*") return value % step === 0;
    if (range.includes("-")) {
      const [a, b] = range.split("-").map((v) => parseInt(v, 10));
      return value >= a && value <= b && (value - a) % step === 0;
    }
    return parseInt(range, 10) === value;
  });
}

export function cronMatches(cron: string, date = new Date()): boolean {
  const f = cron.trim().split(/\s+/);
  if (f.length !== 5) return false;
  const p = jakartaParts(date);
  return (
    matchField(f[0], p.minute) &&
    matchField(f[1], p.hour) &&
    matchField(f[2], p.dayOfMonth) &&
    matchField(f[3], p.month) &&
    matchField(f[4], p.dayOfWeek)
  );
}

export async function jakartaDayRange(offsetDays = 0): Promise<{ start: Date; end: Date; key: string }> {
  const base = jakartaStartOfDay();
  const start = new Date(base.getTime() + offsetDays * 86400000);
  const end = new Date(start.getTime() + 86400000);
  return { start, end, key: start.toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" }) };
}

export async function countMessagesToday(): Promise<number> {
  const { start, end } = await jakartaDayRange(0);
  return db.messageLog.count({ where: { timestamp: { gte: start, lt: end } } });
}
