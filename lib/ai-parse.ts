/**
 * Parse respons AI menjadi array SummaryRow secara tangguh.
 * Provider kadang membalas JSON ter-escape ([{\"waktu\":…}]) atau dibungkus
 * code fence — normalkan dulu sebelum JSON.parse. Gagal total → [].
 */
export function parseSummaryArray(text: string): unknown[] {
  const cleaned = text
    .replace(/```(?:json)?/gi, "")
    .trim();

  const match = cleaned.match(/\[[\s\S]*\]/);
  if (!match) return [];

  const candidates = [
    match[0],
    match[0].replace(/\\"/g, '"').replace(/\\\\/g, "\\"),
    match[0].replace(/\\(.)/g, "$1"),
  ];

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate) as unknown;
      if (Array.isArray(parsed)) return parsed;
    } catch {
      // coba kandidat normalisasi berikutnya
    }
  }
  try {
    const parsed = JSON.parse(cleaned) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const record = parsed as Record<string, unknown>;
      for (const key of ["rows", "data", "items", "results", "summary"]) {
        if (Array.isArray(record[key])) return record[key] as unknown[];
      }
    }
  } catch {
    // bukan JSON objek utuh — lanjutkan fallback kosong
  }
  return [];
}
