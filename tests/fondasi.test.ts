import { describe, expect, it } from "vitest";
import { cronMatches } from "@/lib/cron";
import { resolveReportDestination, rowsToMarkdown } from "@/lib/summarizer";
import { kpiSyncPayloadSchema } from "@/lib/kpi-sync-schema";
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

describe("kpiSyncPayloadSchema (kontrak CakraHR → WA-Pulse)", () => {
  const valid = {
    source_system: "CAKRAHR",
    periode: "2026-12",
    batch: "1_of_1",
    data: [{
      nik: "EMP-0001",
      nama: "Uji",
      perusahaan: "PT Uji Coba",
      idempotency_key: "EMP-0001|2026-12",
      hari_kerja_hadir: 20,
      hari_dinas_luar: 2,
      total_menit_terlambat: 15,
      rata_rata_kpi_harian: 88.5,
      skor_kpi_final: 90,
      status_approval: "verified",
    }],
  };

  it("payload valid lolos", () => {
    expect(kpiSyncPayloadSchema.safeParse(valid).success).toBe(true);
  });

  it("periode bukan YYYY-MM ditolak", () => {
    expect(kpiSyncPayloadSchema.safeParse({ ...valid, periode: "Desember 2026" }).success).toBe(false);
  });

  it("batch kosong dan >100 baris ditolak", () => {
    expect(kpiSyncPayloadSchema.safeParse({ ...valid, data: [] }).success).toBe(false);
    const big = { ...valid, data: Array.from({ length: 101 }, (_, i) => ({ ...valid.data[0], nik: `E${i}`, idempotency_key: `E${i}|2026-12` })) };
    expect(kpiSyncPayloadSchema.safeParse(big).success).toBe(false);
  });
});

describe("token QR login cloud", () => {
  it("roundtrip valid, tamper & kedaluwarsa ditolak", async () => {
    const prev = process.env.ENCRYPTION_KEY;
    process.env.ENCRYPTION_KEY = "unit-test-secret-32chars-minimum!!";
    try {
      const { createCloudLoginToken, verifyCloudLoginToken } = await import("@/lib/cloud-qr");
      const now = 1_700_000_000_000;
      const token = createCloudLoginToken(now);
      expect(verifyCloudLoginToken(token, now + 60_000)).toBe(true);
      expect(verifyCloudLoginToken(token, now + 6 * 60_000)).toBe(false); // >5 menit
      expect(verifyCloudLoginToken(token.slice(0, -2) + "xx", now)).toBe(false);
      expect(verifyCloudLoginToken("bukan-token", now)).toBe(false);
    } finally {
      if (prev === undefined) delete process.env.ENCRYPTION_KEY;
      else process.env.ENCRYPTION_KEY = prev;
    }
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

describe("readCommitHash", () => {
  it("baca hash dari ref branch dan detached HEAD", async () => {
    const fs = await import("node:fs");
    const os = await import("node:os");
    const path = await import("node:path");
    const { readCommitHash } = await import("@/lib/commit-hash");

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gitdir-"));
    try {
      const hash = "a".repeat(40);
      fs.mkdirSync(path.join(dir, "refs", "heads"), { recursive: true });
      fs.writeFileSync(path.join(dir, "HEAD"), "ref: refs/heads/main\n");
      fs.writeFileSync(path.join(dir, "refs", "heads", "main"), hash + "\n");
      expect(readCommitHash(dir)).toBe(hash);

      fs.writeFileSync(path.join(dir, "HEAD"), "b".repeat(40) + "\n");
      expect(readCommitHash(dir)).toBe("b".repeat(40));

      expect(readCommitHash(path.join(dir, "tidak-ada"))).toBeNull();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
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
