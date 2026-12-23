import { describe, expect, it } from "vitest";
import { composeRollingDigest } from "@/lib/group-summary-service";
import { detectImportantMessage } from "@/lib/repositories/messages";

describe("detectImportantMessage (feed pesan penting)", () => {
  it("menandai pesan jual-beli/harga", () => {
    expect(detectImportantMessage("Dijual Vario 125 2020 harga 14,5jt nego")).toBe(true);
    expect(detectImportantMessage("hubungi wa 081234567890")).toBe(true);
    expect(detectImportantMessage("Rp8.500.000 saja kak")).toBe(true);
  });

  it("tidak menandai obrolan biasa", () => {
    expect(detectImportantMessage("makasih banyak infonya kak")).toBe(false);
    expect(detectImportantMessage("up")).toBe(false);
  });
});

describe("composeRollingDigest (rolling summary)", () => {
  it("tanpa ringkasan sebelumnya: pakai yang terkini apa adanya", () => {
    expect(composeRollingDigest(null, "Baru")).toBe("Baru");
    expect(composeRollingDigest("  ", "Baru")).toBe("Baru");
  });

  it("menggabungkan periode sebelumnya + terbaru", () => {
    const joined = composeRollingDigest("Lama: A", "Baru: B");
    expect(joined).toContain("Lama: A");
    expect(joined).toContain("--- Periode terbaru ---");
    expect(joined).toContain("Baru: B");
  });
});
