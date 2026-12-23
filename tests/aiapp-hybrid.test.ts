import { describe, expect, it } from "vitest";
import {
  buildLocalAnswer,
  evaluateGate,
  isNumericQuestion,
  parseRupiah,
  scoreChunks,
  tokenize,
  type ChunkLike,
} from "@/lib/ai-retrieval";

function chunk(partial: Partial<ChunkLike>): ChunkLike {
  return {
    id: "c1",
    sourceType: "message",
    sourceId: "m1",
    reportId: null,
    groupJid: "6281357675049-1535704102@g.us",
    senderLabel: "Andik Warung",
    timestamp: new Date("2026-12-21T08:21:00Z"),
    text: "Dijual Vario 125 2020 harga 14,5jt nego Singosari",
    searchText: "andik warung dijual vario 125 2020 harga 14,5jt nego singosari",
    ...partial,
  };
}

const corpus: ChunkLike[] = [
  chunk({}),
  chunk({
    id: "c2",
    sourceId: "m2",
    senderLabel: "Budi Jaya Motor",
    text: "Mio M3 2015 surat lengkap hidup harga 8,5jt",
    searchText: "budi jaya motor mio m3 2015 surat lengkap hidup harga 8,5jt",
  }),
  chunk({
    id: "c3",
    sourceId: "m3",
    senderLabel: "Andik Warung",
    text: "Beat 2019 mesin halus harga 9jt pajak mati",
    searchText: "andik warung beat 2019 mesin halus harga 9jt pajak mati",
  }),
];

describe("retrieval lokal TF-IDF (/aiapp hybrid)", () => {
  it("tokenize membuang kata umum dan menormalkan", () => {
    expect(tokenize("Berapa harga Mio M3 yang di grup?")).toContain("mio");
    expect(tokenize("apa yang ada di grup")).toEqual([]);
  });

  it("pertanyaan produk mengembalikan chunk yang benar di peringkat atas", () => {
    const scored = scoreChunks(corpus, "mio m3 lengkap hidup");
    expect(scored.length).toBeGreaterThan(0);
    expect(scored[0].chunk.sourceId).toBe("m2");
  });

  it("pertanyaan penjual memprioritaskan pesan pengirim itu", () => {
    const scored = scoreChunks(corpus, "vario andik");
    expect(scored[0].chunk.sourceId).toBe("m1");
  });

  it("gate abstain bila tidak ada bukti yang cocok", () => {
    const scored = scoreChunks(corpus, "xylophone zebra landing");
    const gate = evaluateGate(scored);
    expect(gate.ok).toBe(false);
  });

  it("gate lolos bila bukti kuat", () => {
    const scored = scoreChunks(corpus, "mio m3 lengkap hidup harga");
    expect(evaluateGate(scored).ok).toBe(true);
  });

  it("gate melaporkan TIDAK_ADA_DATA untuk hasil kosong", () => {
    expect(evaluateGate([])).toEqual({ ok: false, reason: "TIDAK_ADA_DATA" });
  });

  it("jawaban ekstraktif menyertakan sitasi sumber", () => {
    const scored = scoreChunks(corpus, "mio m3 lengkap hidup");
    const answer = buildLocalAnswer(scored);
    expect(answer).toContain("Budi Jaya Motor");
    expect(answer).toContain("[message:m2");
  });
});

describe("angka dari kode, bukan model", () => {
  it("isNumericQuestion mengenali pertanyaan agregat", () => {
    expect(isNumericQuestion("berapa total pesan di grup?")).toBe(true);
    expect(isNumericQuestion("siapa pengirim terbanyak?")).toBe(true);
    expect(isNumericQuestion("apa harga mio m3?")).toBe(false);
  });

  it("parseRupiah menangani format singkatan dan penuh", () => {
    expect(parseRupiah("Rp14,5jt")).toBe(14_500_000);
    expect(parseRupiah("Rp 8.500.000")).toBe(8_500_000);
    expect(parseRupiah("9 juta")).toBe(9_000_000);
    expect(parseRupiah("nego tipis")).toBeNull();
  });
});
