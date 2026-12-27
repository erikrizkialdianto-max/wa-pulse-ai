import { describe, expect, it } from "vitest";
import { cronMatches } from "@/lib/cron";
import { isSalesGroup, resolveReportDestination, rowsToMarkdown } from "@/lib/summarizer";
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

describe("isSalesGroup (bentuk rangkuman per grup)", () => {
  it("nama grup jual-beli selalu terstruktur", () => {
    expect(isSalesGroup("Jualbeli Motor/mbil Malng", ["halo"])).toBe(true);
    expect(isSalesGroup("LAPAK MOTOR BEKAS", [])).toBe(true);
  });

  it("grup umum dengan obrolan biasa bukan grup jual-beli", () => {
    expect(
      isSalesGroup("Kendedes Family", [
        "besok kumpul jam berapa?",
        "siap, bawa camilan ya",
        "aku telat sedikit",
        "foto kemarin bagus",
        "sampai jumpa",
      ]),
    ).toBe(false);
    expect(isSalesGroup("Test", ["halo", "apa kabar"])).toBe(false);
  });

  it("nama umum tetapi isi didominasi jualan kendaraan -> terstruktur", () => {
    expect(
      isSalesGroup("Info Malang", [
        "Beat 2019 plat N dijual 9jt nego",
        "Mio M3 2015 Rp8,5jt lengkap",
        "Vario 125 cc 150 harga buka 12jt",
        "STNK BPKB ada semua",
        "barter Scoopy boleh",
      ]),
    ).toBe(true);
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

  it("memetakan hasil ke kelompok kecil per penjual, sumbernya terikat per kelompok", () => {
    const md = rowsToMarkdown(
      [
        { waktu: "15.21", penjual: "Andik Warung", item: "Vario 125", spesifikasi: "2020, Singosari", harga: "Rp14,5jt", media: "-" },
        { waktu: "15.30", penjual: "Budi Jaya Motor", item: "Mio M3", spesifikasi: "2015, lengkap hidup", harga: "Rp8,5jt", media: "-" },
        { waktu: "15.40", penjual: "Andik Warung", item: "Beat 2019", spesifikasi: "mesin halus", harga: "Rp9jt", media: "-" },
      ],
      "Jualbeli",
      [
        { timestamp: new Date("2026-12-21T08:21:00Z"), senderName: "Andik Warung", senderNumber: "6285733355811", content: "Vario 125 2020 harga 14,5jt" },
        { timestamp: new Date("2026-12-21T08:30:00Z"), senderName: "Budi Jaya Motor", senderNumber: "6281200000002", content: "Mio M3 2015 lengkap hidup 8,5jt" },
      ],
    );
    // baris-baris Andik tergabung dalam satu kelompok, sesudah Budi
    const andikAt = md.indexOf("Kelompok 1 — Andik Warung");
    const budiAt = md.indexOf("Kelompok 2 — Budi Jaya Motor");
    expect(andikAt).toBeGreaterThanOrEqual(0);
    expect(budiAt).toBeGreaterThan(andikAt);
    const andikSection = md.slice(andikAt, budiAt);
    expect(andikSection).toContain("Vario 125");
    expect(andikSection).toContain("Beat 2019");
    expect(andikSection).toContain("Sumber (1 pesan):");
    expect(andikSection).toContain("Vario 125 2020 harga 14,5jt");
    expect(md.slice(budiAt)).toContain("Mio M3 2015 lengkap hidup 8,5jt");
  });

  it("kosong: pesan sumber dikelompokkan per pengirim", () => {
    const md = rowsToMarkdown([], "Jualbeli", [
      { timestamp: new Date("2026-12-21T08:21:53Z"), senderName: "Erikrizki", content: "lokasi pakisaji" },
      { timestamp: new Date("2026-12-21T08:22:53Z"), senderName: "Andik Warung", content: "beatnya sudah laku" },
      { timestamp: new Date("2026-12-21T08:23:53Z"), senderName: "Erikrizki", content: "siap, terima kasih" },
    ]);
    expect(md).toContain("Kelompok 1 — Erikrizki");
    expect(md).toContain("Kelompok 2 — Andik Warung");
    // kedua pesan Erikrizi tergabung di kelompoknya sebelum kelompok Andik
    expect(md.indexOf("lokasi pakisaji")).toBeLessThan(md.indexOf("siap, terima kasih"));
    expect(md.indexOf("siap, terima kasih")).toBeLessThan(md.indexOf("beatnya sudah laku"));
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

describe("normalisasi nomor penerima", () => {
  it("nomor polos lokal 08 menjadi JID internasional; kosong menjadi null", async () => {
    const { normalizeRecipient, toPlainPhoneInput } = await import("@/lib/phone");
    expect(normalizeRecipient("0812-3456-789")).toBe("628123456789@s.whatsapp.net");
    expect(normalizeRecipient("628123456789")).toBe("628123456789@s.whatsapp.net");
    expect(normalizeRecipient("123@g.us")).toBe("123@g.us");
    expect(normalizeRecipient("")).toBeNull();
    expect(normalizeRecipient(null)).toBeNull();
    expect(toPlainPhoneInput("628123456789@s.whatsapp.net")).toBe("08123456789");
  });

  it("resolveReportDestination menormalisasi nomor polos tersimpan", async () => {
    const { resolveReportDestination } = await import("@/lib/summarizer");
    expect(resolveReportDestination("08123456789", "628111", "123@g.us")).toBe("628123456789@s.whatsapp.net");
  });
});

describe("mergeConsecutiveMessages + estimateTokens", () => {
  const at = (sec: number) => new Date(Date.UTC(2026, 11, 21, 8, 0, sec));
  const msg = (sec: number, sender: string, content: string) => ({
    senderName: sender, senderNumber: sender, content, timestamp: at(sec),
  });

  it("pesan beruntun pengirim sama dalam 2 menit digabung; jeda panjang tidak", async () => {
    const { mergeConsecutiveMessages } = await import("@/lib/message-grouping");
    const merged = mergeConsecutiveMessages([
      msg(0, "A", "[foto vario]"),
      msg(30, "A", "Vario 160 2023 merah"),
      msg(90, "A", "Harga 21jt nego"),
      msg(600, "A", "Repost barang sama"),
      msg(620, "B", "Minat gan"),
    ]);
    expect(merged).toHaveLength(3);
    expect(merged[0].content).toContain("Harga 21jt nego");
    expect(merged[0].content).toContain("[foto vario]");
    expect(merged[1].content).toBe("Repost barang sama");
    expect(merged[2].senderName).toBe("B");
  });

  it("estimasi token = total karakter / 4 dibulatkan ke atas", async () => {
    const { estimateTokens } = await import("@/lib/message-grouping");
    expect(estimateTokens([{ content: "12345678" }])).toBe(2);
    expect(estimateTokens([])).toBe(0);
  });
});

describe("detectMedia", () => {
  it("klasifikasikan image/video/audio/sticker/dokumen/teks", async () => {
    const { detectMedia } = await import("@/lib/media-detect");
    expect(detectMedia({ imageMessage: { mimetype: "image/jpeg", caption: "cap" } }).type).toBe("IMAGE");
    expect(detectMedia({ stickerMessage: { mimetype: "image/webp" } }).type).toBe("IMAGE");
    expect(detectMedia({ videoMessage: { caption: "Obral" } }).type).toBe("VIDEO");
    expect(detectMedia({ audioMessage: { mimetype: "audio/ogg" } }).type).toBe("AUDIO");
    expect(detectMedia({ documentMessage: { mimetype: "application/pdf" } }).type).toBe("DOCUMENT");
    // Pesan sekali lihat & sementara: isi aslinya di dalam pembungkus.
    expect(detectMedia({ viewOnceMessage: { message: { imageMessage: { caption: "sekali lihat" } } } }).type).toBe("IMAGE");
    expect(detectMedia({ ephemeralMessage: { message: { audioMessage: { mimetype: "audio/ogg; codecs=opus" } } } }).type).toBe("AUDIO");
    const doc = detectMedia({ documentWithCaptionMessage: { message: { documentMessage: { mimetype: "application/pdf", caption: "kontrak" } } } });
    expect(doc.type).toBe("DOCUMENT");
    expect(doc.caption).toBe("kontrak");
    const text = detectMedia({ extendedTextMessage: { text: "halo" } });
    expect(text.type).toBe("TEXT");
    expect(text.caption).toBe("halo");
  });
});

describe("parseSummaryArray", () => {
  it("JSON normal, fence, dan JSON ter-escape dari provider", async () => {
    const { parseSummaryArray } = await import("@/lib/ai-parse");
    expect(parseSummaryArray('[{"waktu":"07.55"}]')).toEqual([{ waktu: "07.55" }]);
    expect(parseSummaryArray('```json\n[{"waktu":"07.55"}]\n```')).toEqual([{ waktu: "07.55" }]);
    expect(parseSummaryArray('[{\\"waktu\\":\\"07.55\\",\\"penjual\\":\\"A\\"}]')).toEqual([{ waktu: "07.55", penjual: "A" }]);
    expect(parseSummaryArray("bukan json sama sekali")).toEqual([]);
    expect(parseSummaryArray("[]")).toEqual([]);
  });
});

describe("formatRowsForConclusion + buildReportSendText", () => {
  it("baris terstruktur diformat untuk bahan kesimpulan", async () => {
    const { formatRowsForConclusion } = await import("@/lib/ai");
    const text = formatRowsForConclusion([
      { waktu: "07.55", penjual: "Andik", item: "Vario 125", spesifikasi: "2020 Singosari", harga: "Rp14,5jt", media: "foto" },
    ]);
    expect(text).toContain("Andik");
    expect(text).toContain("Rp14,5jt");
    expect(formatRowsForConclusion([])).toContain("tidak ada baris");
  });

  it("teks kirim memakai kesimpulan bila ada", async () => {
    const { buildReportSendText } = await import("@/lib/summarizer");
    expect(buildReportSendText("Grup A", "MD", "Kesimpulan kita")).toContain("Kesimpulan kita");
    expect(buildReportSendText("Grup A", "MD-ASLI", null)).toBe("MD-ASLI");
  });
});

describe("buildConclusionContext", () => {
  it("pesan sumber ikut masuk konteks walau baris terstruktur kosong", async () => {
    const { buildConclusionContext } = await import("@/lib/ai");
    const ctx = buildConclusionContext([], [
      { senderName: "Roni", content: "Vario 160 2023 harga 21jt", timestamp: new Date("2026-12-21T07:12:00Z") },
    ]);
    expect(ctx).toContain("tidak ada baris terstruktur");
    expect(ctx).toContain("Roni");
    expect(ctx).toContain("Vario 160 2023");
  });
});

describe("buildChatContext", () => {
  it("konteks berisi laporan terakhir dan pesan sumbernya", async () => {
    const { buildChatContext } = await import("@/lib/chatbot-context");
    const ctx = buildChatContext(
      [{ groupName: "Jualbeli", createdAt: new Date("2026-12-21T07:24:00Z"), conclusion: "Ada 3 unit vario", markdownSummary: "md" }],
      [{ groupName: "Jualbeli", senderName: "Roni", content: "Vario 160 harga 21jt", aiVisionNote: "foto motor merah", timestamp: new Date("2026-12-21T07:12:00Z") }],
    );
    expect(ctx).toContain("Ada 3 unit vario");
    expect(ctx).toContain("Roni");
    expect(ctx).toContain("foto motor merah");
    expect(buildChatContext([], [])).toContain("belum ada data");
  });
});

describe("disconnectAlertDue", () => {
  it("alert hanya setelah 5 menit offline dan sekali per episode", async () => {
    const { disconnectAlertDue } = await import("@/lib/disconnect-alert");
    const t0 = 1_700_000_000_000;
    expect(disconnectAlertDue({ offlineSince: null, alerted: false }, t0 + 999_999)).toBe(false);
    expect(disconnectAlertDue({ offlineSince: t0, alerted: false }, t0 + 4 * 60_000)).toBe(false);
    expect(disconnectAlertDue({ offlineSince: t0, alerted: false }, t0 + 5 * 60_000)).toBe(true);
    expect(disconnectAlertDue({ offlineSince: t0, alerted: true }, t0 + 60 * 60_000)).toBe(false);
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
