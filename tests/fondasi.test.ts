import { describe, expect, it } from "vitest";
import { cronMatches } from "@/lib/cron";
import { resolveReportDestination, rowsToMarkdown } from "@/lib/summarizer";
import { validateServerEnv } from "@/lib/env";
import { checkRateLimit, clearAttempts, recordAttempt } from "@/lib/rate-limit";

// WIB = UTC+7. 2026-12-21T10:00:00Z == 17:00 WIB.
const at17Wib = new Date("2026-12-21T10:00:00Z");
const at1730Wib = new Date("2026-12-21T10:30:00Z");

describe("cronMatches (jadwal WIB)", () => {
  it("cocok harian 17:00", () => {
    expect(cronMatches("0 17 * * *", at17Wib)).toBe(true);
    expect(cronMatches("0 17 * * *", at1730Wib)).toBe(false);
  });

  it("cocok rentang jam 12 & 20", () => {
    expect(cronMatches("0 12,20 * * *", new Date("2026-12-21T05:00:00Z"))).toBe(true); // 12:00 WIB
    expect(cronMatches("0 12,20 * * *", at17Wib)).toBe(false);
  });

  it("\"manual\" tidak pernah cocok", () => {
    expect(cronMatches("manual", at17Wib)).toBe(false);
  });
});

describe("rowsToMarkdown", () => {
  it("baris terstruktur menjadi tabel", () => {
    const md = rowsToMarkdown(
      [{ waktu: "15.21", penjual: "Andik Warung", item: "Vario 125", spesifikasi: "2020, Singosari", harga: "Rp14,5jt", media: "-" }],
      "Jualbeli",
    );
    expect(md).toContain("Andik Warung");
    expect(md).toContain("Rp14,5jt");
  });

  it("kosong: tampilkan isi pesan apa adanya, bukan tabel hampa", () => {
    const md = rowsToMarkdown([], "Jualbeli", [
      { timestamp: new Date("2026-12-21T08:21:53Z"), senderName: "Erikrizki", content: "lokasi" },
    ]);
    expect(md).toContain("Erikrizki");
    expect(md).toContain("lokasi");
    expect(md).not.toContain("|---|---|");
  });
});

describe("resolveReportDestination", () => {
  it("targetRecipient grup menang bila diisi", () => {
    expect(resolveReportDestination("628999@s.whatsapp.net", "628111", "123@g.us")).toBe("628999@s.whatsapp.net");
  });
  it("kosong → nomor login QR sesi", () => {
    expect(resolveReportDestination(null, "628111", "123@g.us")).toBe("628111");
    expect(resolveReportDestination("", "628111", "123@g.us")).toBe("628111");
  });
  it("keduanya kosong → JID grup asal", () => {
    expect(resolveReportDestination(null, null, "123@g.us")).toBe("123@g.us");
  });
});

describe("rate limit login", () => {
  it("memblokir setelah batas percobaan gagal dan pulih setelah jendela lewat", () => {
    const key = "login:test-unit";
    const t0 = 1_700_000_000_000;
    clearAttempts(key);
    for (let i = 0; i < 5; i++) recordAttempt(key, 900_000, t0);
    expect(checkRateLimit(key, 5, 900_000, t0).allowed).toBe(false);
    expect(checkRateLimit(key, 5, 900_000, t0 + 900_000).allowed).toBe(true);
    clearAttempts(key);
  });
});

describe("validateServerEnv", () => {
  it("melaporkan variabel wajib yang kosong", () => {
    const prev = { ...process.env };
    delete process.env.DATABASE_URL;
    delete process.env.ADMIN_PASSWORD;
    delete process.env.ENCRYPTION_KEY;
    try {
      const result = validateServerEnv();
      expect(result.missing).toEqual(expect.arrayContaining(["DATABASE_URL", "ADMIN_PASSWORD"]));
      expect(result.missing).not.toContain("ENCRYPTION_KEY");
    } finally {
      process.env = prev;
    }
  });
});
