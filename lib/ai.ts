import { GoogleGenAI, Type } from "@google/genai";
import { parseSummaryArray } from "@/lib/ai-parse";
import { displaySenderName } from "@/lib/message-grouping";
import { z } from "zod";
import { getSettings } from "@/lib/settings";
import { recordAiUsage } from "@/lib/repositories/ai-usage";
import { AI_CALL_TIMEOUT_MS, withAiTimeout, wrapAsData } from "@/lib/ai-meta";

export interface SummaryRow {
  waktu: string;
  penjual: string;
  item: string;
  spesifikasi: string;
  harga: string;
  media: string;
}

function client(apiKey: string) {
  return new GoogleGenAI({ apiKey });
}

async function openRouterChat(
  apiKey: string,
  model: string,
  messages: Array<{ role: string; content: unknown }>,
  jsonObject = false,
  baseUrl?: string,
): Promise<string> {
  // Base URL OpenAI-compatible: preset picker UI (OpenRouter/OpenAI/DeepSeek/
  // Groq/xAI/Mistral) disimpan di Settings.aiBaseUrl; default OpenRouter.
  const resolvedBase = (
    baseUrl ||
    (await getSettings().catch(() => null))?.aiBaseUrl ||
    process.env.OPENROUTER_BASE_URL ||
    "https://openrouter.ai/api/v1"
  ).replace(/\/$/, "");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AI_CALL_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`${resolvedBase}/chat/completions`, {
      method: "POST",
      signal: controller.signal,
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.2,
        ...(jsonObject ? { response_format: { type: "json_object" } } : {}),
      }),
    });
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") {
      throw new Error("TIMEOUT: panggilan model melebihi batas waktu");
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw new Error(`OpenRouter HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  return json.choices?.[0]?.message?.content ?? "";
}

const SUMMARY_SCHEMA = {
  type: Type.ARRAY,
  items: {
    type: Type.OBJECT,
    properties: {
      waktu: { type: Type.STRING, description: "Waktu pesan (HH:mm)" },
      penjual: { type: Type.STRING, description: "Nama penjual/pengirim" },
      item: { type: Type.STRING, description: "Nama barang/unit yang ditawarkan" },
      spesifikasi: { type: Type.STRING, description: "Tahun, kondisi, lokasi, plat nomor bila disebut" },
      harga: { type: Type.STRING, description: "Harga dalam format Rupiah jelas, atau '-' bila tidak disebut" },
      media: { type: Type.STRING, description: "Status media: Foto/Video/Audio/Dokumen/tanpa media" },
    },
    required: ["waktu", "penjual", "item", "spesifikasi", "harga", "media"],
  },
};

const summaryRowSchema = z.object({
  waktu: z.string(),
  penjual: z.string(),
  item: z.string(),
  spesifikasi: z.string(),
  harga: z.string(),
  media: z.string(),
});

/**
 * Validasi server atas baris hasil model (kedua provider): baris yang
 * tidak sesuai skema dibuang; bila mayoritas baris invalid, ekstraksi
 * dianggap gagal total (pemanggil memakai fallback).
 */
export function validateSummaryRows(parsed: unknown[]): SummaryRow[] {
  if (!parsed.length) return [];
  const valid: SummaryRow[] = [];
  for (const item of parsed) {
    const result = summaryRowSchema.safeParse(item);
    if (result.success) valid.push(result.data);
  }
  if (valid.length <= parsed.length / 2) return [];
  return valid;
}

export async function summarizeStructured(params: {
  messages: Array<{ senderName: string; senderNumber: string; content: string; aiVisionNote?: string | null; mediaUrl?: string | null; timestamp: Date }>;
  systemPrompt: string;
  groupName: string;
}): Promise<SummaryRow[]> {
  const cfg = await getSettings();

  const grouped = new Map<string, typeof params.messages>();
  for (const m of params.messages) {
    const key = m.senderNumber || m.senderName || "anon";
    const list = grouped.get(key) ?? [];
    list.push(m);
    grouped.set(key, list);
  }

  const transcript = [...grouped.entries()]
    .map(([sender, msgs]) => {
      const lines = msgs.map((m) => {
        const time = new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(m.timestamp);
        const vision = m.aiVisionNote ? ` [catatan AI atas media: ${m.aiVisionNote}]` : "";
        const media = m.mediaUrl ? " (ada lampiran)" : "";
        return `  ${time} ${m.content}${vision}${media}`;
      });
      return `${displaySenderName(msgs[0]?.senderName, msgs[0]?.senderNumber, params.groupName)}:\n${lines.join("\n")}`;
    })
    .join("\n\n");

  // Gemini didahulukan bila key tersedia (jauh lebih cepat dari router gratis).
  if (cfg.geminiApiKey) {
    try {
      const ai = client(cfg.geminiApiKey);
      void recordAiUsage("gemini", cfg.geminiModel);
      const res = await withAiTimeout(ai.models.generateContent({
        model: cfg.geminiModel,
        contents: `Grup: ${params.groupName}\n\n${params.systemPrompt}\n\n${wrapAsData("percakapan grup", transcript)}`,
        config: { responseMimeType: "application/json", responseSchema: SUMMARY_SCHEMA },
      }));
      return validateSummaryRows(parseSummaryArray(res.text ?? "[]"));
    } catch {
      // jatuh ke jalur provider di bawah
    }
  }

  // Fallback OpenRouter bila key-nya ada (termasuk saat Gemini gagal
  // karena kuota habis), apa pun provider utama di Settings.
  if (cfg.openRouterApiKey) {
    const system = `${params.systemPrompt}\n\nBalas HANYA JSON array valid berisi objek {waktu, penjual, item, spesifikasi, harga, media}. Tanpa teks lain.`;
    const call = (jsonObject: boolean) =>
      openRouterChat(cfg.openRouterApiKey, cfg.openRouterModel, [
        { role: "system", content: system },
        { role: "user", content: `Grup: ${params.groupName}\n\n${wrapAsData("percakapan grup", transcript)}` },
      ], jsonObject);
    let text: string;
    try {
      text = await call(true);
    } catch (e) {
      if (/400|response_format/i.test(e instanceof Error ? e.message : "")) {
        text = await call(false);
      } else {
        throw e;
      }
    }
    return validateSummaryRows(parseSummaryArray(text));
  }

  if (!cfg.geminiApiKey) throw new Error("GEMINI_API_KEY belum diatur di Settings.");
  const ai = client(cfg.geminiApiKey);
  void recordAiUsage("gemini", cfg.geminiModel);
  const res = await withAiTimeout(ai.models.generateContent({
    model: cfg.geminiModel,
    contents: `Grup: ${params.groupName}\n\n${params.systemPrompt}\n\nPercakapan:\n${transcript}`,
    config: { responseMimeType: "application/json", responseSchema: SUMMARY_SCHEMA },
  }));

  const text = res.text ?? "[]";
  return validateSummaryRows(parseSummaryArray(text));
}

/**
 * Ringkasan teks bebas mengikuti prompt pengguna apa adanya (mis. prompt
 * percakapan "apa kesimpulan dari semua percakapan"). Dipakai sebagai
 * fallback bila ekstraksi tabel terstruktur menghasilkan nol baris.
 */
export async function summarizeFreeText(params: {
  messages: Array<{ senderName: string; senderNumber: string; content: string; aiVisionNote?: string | null; timestamp: Date }>;
  systemPrompt: string;
  groupName: string;
}): Promise<string> {
  const cfg = await getSettings();

  const grouped = new Map<string, typeof params.messages>();
  for (const m of params.messages) {
    const key = m.senderNumber || m.senderName || "anon";
    const list = grouped.get(key) ?? [];
    list.push(m);
    grouped.set(key, list);
  }
  const transcript = [...grouped.entries()]
    .map(([sender, msgs]) => {
      const lines = msgs.map((m) => {
        const time = new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(m.timestamp);
        const vision = m.aiVisionNote ? ` [isi media: ${m.aiVisionNote}]` : "";
        return `  ${time} ${m.content}${vision}`;
      });
      return `${displaySenderName(msgs[0]?.senderName, msgs[0]?.senderNumber, params.groupName)}:\n${lines.join("\n")}`;
    })
    .join("\n\n");

  const instruction = `${params.systemPrompt}\n\nTulis ringkasan dalam Bahasa Indonesia mengikuti instruksi prompt di atas. Langsung ke isi, tanpa pendahuluan.`;

  if (cfg.geminiApiKey) {
    try {
      const ai = client(cfg.geminiApiKey);
      void recordAiUsage("gemini", cfg.geminiModel);
      const res = await withAiTimeout(ai.models.generateContent({
        model: cfg.geminiModel,
        contents: `Grup: ${params.groupName}\n\n${instruction}\n\n${wrapAsData("percakapan grup", transcript)}`,
      }));
      const text = (res.text ?? "").trim();
      if (text) return text;
    } catch {
      // jatuh ke jalur provider di bawah
    }
  }

  // Fallback OpenRouter bila key-nya ada (termasuk saat Gemini gagal
  // karena kuota habis), apa pun provider utama di Settings.
  if (cfg.openRouterApiKey) {
    const text = await openRouterChat(cfg.openRouterApiKey, cfg.openRouterModel, [
      { role: "system", content: instruction },
      { role: "user", content: `Grup: ${params.groupName}\n\n${wrapAsData("percakapan grup", transcript)}` },
    ]);
    return text.trim();
  }

  if (!cfg.geminiApiKey) throw new Error("GEMINI_API_KEY belum diatur di Settings.");
  const ai = client(cfg.geminiApiKey);
  void recordAiUsage("gemini", cfg.geminiModel);
  const res = await withAiTimeout(ai.models.generateContent({
    model: cfg.geminiModel,
    contents: `Grup: ${params.groupName}\n\n${instruction}\n\n${wrapAsData("percakapan grup", transcript)}`,
  }));
  return (res.text ?? "").trim();
}

/** Teks baris terstruktur untuk bahan kesimpulan tahap 2 (fungsi murni). */
export function formatRowsForConclusion(rows: SummaryRow[]): string {
  if (!rows.length) return "(tidak ada baris terstruktur pada hasil ekstraksi)";
  return rows
    .map((r) => `- ${r.waktu} | ${r.penjual} | ${r.item} — ${r.spesifikasi} | ${r.harga} | ${r.media}`)
    .join("\n");
}

/**
 * Tahap 2 — kesimpulan dari data hasil ekstraksi mengikuti prompt pengguna.
 * Input AI adalah baris-baris terstruktur (bukan pesan mentah), sehingga
 * kesimpulan selalu berpijak pada data yang sama dengan tabel hasil.
 */
export interface ConclusionContextMessage {
  senderName: string;
  senderNumber?: string;
  content: string;
  aiVisionNote?: string | null;
  timestamp: Date;
}

/**
 * Konteks kesimpulan (fungsi murni): baris terstruktur DAN pesan sumbernya.
 * Tanpa pesan sumber, pertanyaan tentang pengirim/isi percakapan tidak bisa
 * dijawab bila ekstraksi terstrukturnya kosong (mis. "apa ada anggota roni?").
 */
export function buildConclusionContext(
  rows: SummaryRow[],
  messages: ConclusionContextMessage[],
  groupName?: string,
): string {
  const messageLines = messages.map((m) => {
    const time = new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(m.timestamp);
    const note = m.aiVisionNote ? ` [isi media: ${m.aiVisionNote}]` : "";
    return `- ${time} ${displaySenderName(m.senderName, m.senderNumber, groupName)}: ${m.content.slice(0, 300)}${note}`;
  });
  return [
    "Data terstruktur hasil ekstraksi:",
    formatRowsForConclusion(rows),
    "",
    "Pesan percakapan sumbernya:",
    messageLines.join("\n") || "(tidak ada pesan)",
  ].join("\n");
}

export async function concludeFromRows(params: {
  rows: SummaryRow[];
  prompt: string;
  groupName: string;
  contextMessages?: ConclusionContextMessage[];
}): Promise<string> {
  const cfg = await getSettings();
  const instruction = `${params.prompt}\n\nTulis kesimpulan dalam Bahasa Indonesia berdasarkan HANYA data berikut (baris terstruktur dan pesan percakapan sumbernya). Bila data tidak memuat jawaban, nyatakan terus terang. Langsung ke isi, tanpa pendahuluan.`;
  const context = buildConclusionContext(params.rows, params.contextMessages ?? [], params.groupName);

  if (cfg.geminiApiKey) {
    try {
      const ai = client(cfg.geminiApiKey);
      void recordAiUsage("gemini", cfg.geminiModel);
      const res = await withAiTimeout(ai.models.generateContent({
        model: cfg.geminiModel,
        contents: `Grup: ${params.groupName}\n\n${instruction}\n\n${wrapAsData("data hasil ekstraksi dan pesan sumber", context)}`,
      }));
      const text = (res.text ?? "").trim();
      if (text) return text;
    } catch {
      // jatuh ke jalur provider di bawah
    }
  }

  // Fallback OpenRouter bila key-nya ada (termasuk saat Gemini gagal
  // karena kuota habis), apa pun provider utama di Settings.
  if (cfg.openRouterApiKey) {
    const text = await openRouterChat(cfg.openRouterApiKey, cfg.openRouterModel, [
      { role: "system", content: instruction },
      { role: "user", content: `Grup: ${params.groupName}\n\n${wrapAsData("data hasil ekstraksi dan pesan sumber", context)}` },
    ]);
    return text.trim();
  }

  if (!cfg.geminiApiKey) throw new Error("GEMINI_API_KEY belum diatur di Settings.");
  const ai = client(cfg.geminiApiKey);
  void recordAiUsage("gemini", cfg.geminiModel);
  const res = await withAiTimeout(ai.models.generateContent({
    model: cfg.geminiModel,
    contents: `Grup: ${params.groupName}\n\n${instruction}\n\n${wrapAsData("data hasil ekstraksi dan pesan sumber", context)}`,
  }));
  return (res.text ?? "").trim();
}

/**
 * Chatbot dashboard: tanya-jawab atas konteks data aplikasi.
 * Riwayat percakapan dikirim apa adanya; konteks data disuntikkan sebagai
 * instruksi sistem agar jawaban berpijak pada rangkuman/pesan tersimpan.
 */
export async function chatWithContext(params: {
  history: Array<{ role: "user" | "assistant"; content: string }>;
  contextText: string;
  groupName?: string;
}): Promise<string> {
  const cfg = await getSettings();
  const system = [
    "Kamu asisten WA-Pulse (pemantau grup WhatsApp + perangkum AI).",
    "Jawab HANYA dari konteks data aplikasi berikut; bila jawaban tidak ada di data, katakan terus terang tidak ditemukan di data — jangan mengarang.",
    "Untuk klaim angka (total, jumlah, terbanyak, rata-rata), gunakan HANYA blok ANGKA TERHITUNG SISTEM yang dihitung server dari database; jangan menghitung sendiri dari daftar pesan.",
    "Pengirim pesan di sebuah grup otomatis adalah ANGGOTA grup itu. Bila nama yang ditanyakan muncul sebagai pengirim pesan di grup, jawab YA dia anggota grup tersebut, sebutkan buktinya (waktu dan isi pesannya). Jangan memperdebatkan definisi keanggotaan dari data.",
    "Pertanyaan singkat satu kata/frasa (mis. nama produk/model) biasanya menanyakan ISI pesan, bukan nama pengirim — cari frasa itu di isi pesan dan laporan (terutama bagian PESAN RELEVAN bila ada) dan jawab dengan listing/bukti yang ditemukan; jangan menyimpulkan hanya dari daftar nama pengirim.",
    "Bahasa Indonesia, ringkas dan jelas, sebutkan nama/waktu bila relevan.",
    "Jawab dengan bahasa natural seperti orang ngobrol biasa — JANGAN pakai markdown (tanpa **tebal**, tanpa heading #, tanpa daftar berformat kaku), tanpa simbol berlebihan. Cukup kalimat biasa yang enak dibaca.",
    params.groupName ? `Konteks khusus grup: ${params.groupName}` : "Konteks semua grup terpantau.",
    "",
    wrapAsData("konteks data aplikasi", params.contextText),
  ].join("\n");

  // Sanitasi riwayat: giliran "assistant" dari klien tidak dipercaya
  // (bisa dipalsukan untuk menyuntik konteks). Hanya pesan user yang
  // diteruskan, digabung menjadi satu giliran user.
  const userText = params.history
    .filter((h) => h.role === "user")
    .map((h) => h.content)
    .join("\n\n")
    .trim();

  if (cfg.geminiApiKey) {
    try {
      const ai = client(cfg.geminiApiKey);
      void recordAiUsage("gemini", cfg.geminiModel);
      const res = await withAiTimeout(ai.models.generateContent({
        model: cfg.geminiModel,
        contents: userText ? [{ role: "user", parts: [{ text: userText }] }] : [],
        config: { systemInstruction: system },
      }));
      const text = (res.text ?? "").trim();
      if (text) return text;
    } catch {
      // jatuh ke jalur provider di bawah
    }
  }

  // Fallback OpenRouter bila key-nya ada (termasuk saat Gemini gagal
  // karena kuota habis), apa pun provider utama di Settings.
  if (cfg.openRouterApiKey) {
    const text = await openRouterChat(cfg.openRouterApiKey, cfg.openRouterModel, [
      { role: "system", content: system },
      ...(userText ? [{ role: "user", content: userText }] : []),
    ]);
    return text.trim();
  }

  if (!cfg.geminiApiKey) throw new Error("GEMINI_API_KEY belum diatur di Settings.");
  const ai = client(cfg.geminiApiKey);
  void recordAiUsage("gemini", cfg.geminiModel);
  const res = await withAiTimeout(ai.models.generateContent({
    model: cfg.geminiModel,
    contents: userText ? [{ role: "user", parts: [{ text: userText }] }] : [],
    config: { systemInstruction: system },
  }));
  return (res.text ?? "").trim();
}

let visionCooldownUntil = 0;

function tripVisionCooldown(err: unknown): void {
  const msg = err instanceof Error ? err.message : String(err);
  // 429 provider sibuk cukup jeda pendek; kredensial/harga lama.
  const seconds = /HTTP 429|rate.?limit/i.test(msg) ? 15 : /HTTP (402|401|403)/.test(msg) ? 30 * 60 : 5 * 60;
  visionCooldownUntil = Date.now() + seconds * 1000;
}

export async function analyzeMediaWithVision(buffer: Buffer, mimeType: string): Promise<string> {
  const cfg = await getSettings();
  const isAudio = mimeType.startsWith("audio/");
  const prompt = isAudio
    ? "Transkripsikan audio ini persis seperti yang diucapkan, dalam Bahasa Indonesia bila itu bahasanya. Balas hanya teks transkripsinya."
    : mimeType === "application/pdf" || mimeType.startsWith("text/")
      ? "Ekstrak dan transkripsikan seluruh teks isi dokumen ini apa adanya (termasuk angka dan nama), dalam Bahasa Indonesia bila isinya Bahasa Indonesia. Balas hanya isi dokumennya."
    : "Deskripsikan media ini secara faktual dan singkat dalam Bahasa Indonesia: objek utama, merek/tipe, warna, teks atau plat nomor yang terbaca. Bila ini video, transkripsikan juga ucapan yang terdengar.";
  // Dokumen teks dan PDF dibaca LOKAL tanpa model bila memungkinkan,
  // agar isinya kaya untuk ringkasan tanpa bergantung pada vision API.
  if (mimeType.startsWith("text/")) {
    return buffer.toString("utf8").slice(0, 8000).trim();
  }
  if (mimeType === "application/pdf") {
    try {
      const pdfParse = (await import("pdf-parse")).default as unknown as (
        data: Buffer,
      ) => Promise<{ text: string }>;
      const parsed = await pdfParse(buffer);
      const text = (parsed.text ?? "").replace(/\s+/g, " ").trim();
      if (text.length >= 100) return text.slice(0, 8000);
    } catch {
      // PDF hasil pindai/gambar: lanjut ke jalur model di bawah.
    }
  }

  // Gemini didahulukan untuk media bila key tersedia: jauh lebih andal
  // daripada rantai model gratis OpenRouter yang ketat 429. Gagal/kosong
  // di Gemini jatuh ke rantai OpenRouter di bawah.
  if (cfg.geminiApiKey) {
    try {
      const gemini = client(cfg.geminiApiKey);
      const model = process.env.GEMINI_VISION_MODEL || cfg.geminiModel;
      void recordAiUsage("gemini", cfg.geminiModel);
      const res = await withAiTimeout(gemini.models.generateContent({
        model,
        contents: [{ role: "user", parts: [{ text: prompt }, { inlineData: { mimeType, data: buffer.toString("base64") } }] }],
      }));
      const text = (res.text ?? "").trim();
      if (text) return text;
    } catch (e) {
      console.warn("[vision] Gemini gagal, fallback OpenRouter:", e instanceof Error ? e.message.slice(0, 160) : e);
    }
  }

  // Fallback OpenRouter bila key-nya ada (termasuk saat Gemini gagal
  // karena kuota habis), apa pun provider utama di Settings.
  if (cfg.openRouterApiKey) {
    // Circuit breaker: setelah kegagalan (402/429/503) jangan menghantam
    // API untuk setiap media berikutnya — history sync bisa membawa
    // ratusan media lama dalam sekali jalan.
    if (Date.now() < visionCooldownUntil) return "";
    // Model teks gratis (openrouter/free) tidak bisa melihat gambar /
    // mendengar audio — media selalu lewat model vision khusus.
    const visionModel = process.env.OPENROUTER_VISION_MODEL || "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free";
    const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const tryChain = async (
      models: string[],
      build: (model: string) => Promise<string>,
    ): Promise<string> => {
      let lastError: unknown = null;
      for (const model of models) {
        try {
          return await build(model);
        } catch (e) {
          lastError = e;
          await delay(1500);
        }
      }
      throw lastError ?? new Error("Semua model media gagal.");
    };
    try {
      if (mimeType.startsWith("image/")) {
        const imageUrl = `data:${mimeType};base64,${buffer.toString("base64")}`;
        const imageModels = [...new Set([visionModel, process.env.OPENROUTER_VISION_FALLBACK_MODEL || "nvidia/nemotron-3.5-super-vl:free", "google/gemma-4-31b-it:free", "google/gemma-4-26b-a4b-it:free", "openrouter/free"])];
        return await tryChain(imageModels, (model) =>
          openRouterChat(cfg.openRouterApiKey, model, [
            { role: "user", content: [{ type: "text", text: prompt }, { type: "image_url", image_url: { url: imageUrl } }] },
          ]),
        );
      }
      if (mimeType.startsWith("audio/")) {
        // Model gratis berkemampuan audio-input saat ini: nemotron omni.
        const format = mimeType.split(";")[0].split("/")[1]?.trim() || "ogg";
        const audioModels = [...new Set([visionModel, "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free"])];
        return await tryChain(audioModels, (model) =>
          openRouterChat(cfg.openRouterApiKey, model, [
            {
              role: "user",
              content: [
                { type: "text", text: prompt },
                { type: "input_audio", input_audio: { data: buffer.toString("base64"), format } },
              ],
            },
          ]),
        );
      }
      if (mimeType.startsWith("video/")) {
        const videoModels = [...new Set([visionModel, "nvidia/nemotron-3.5-super-vl:free", "google/gemma-4-31b-it:free", "google/gemma-4-26b-a4b-it:free", "openrouter/free"])];
        return await tryChain(videoModels, (model) =>
          openRouterChat(cfg.openRouterApiKey, model, [
            {
              role: "user",
              content: [
                { type: "text", text: prompt },
                { type: "video_url", video_url: { url: `data:${mimeType};base64,${buffer.toString("base64")}` } },
              ],
            },
          ]),
        );
      }
      if (mimeType === "application/pdf") {
        // PDF pindai (teks lokal kosong): part file lewat model vision.
        const pdfModels = [...new Set([visionModel, "google/gemma-4-31b-it:free", "google/gemma-4-26b-a4b-it:free"])];
        return await tryChain(pdfModels, (model) =>
          openRouterChat(cfg.openRouterApiKey, model, [
            {
              role: "user",
              content: [
                { type: "text", text: prompt },
                { type: "file", file: { filename: "dokumen.pdf", file_data: `data:${mimeType};base64,${buffer.toString("base64")}` } },
              ],
            },
          ]),
        );
      }
      throw new Error(`Jenis media ${mimeType} belum didukung jalur OpenRouter.`);
    } catch (e) {
      tripVisionCooldown(e);
      throw e;
    }
  }
  if (!cfg.geminiApiKey) throw new Error("GEMINI_API_KEY belum diatur di Settings.");
  const ai = client(cfg.geminiApiKey);
  void recordAiUsage("gemini", cfg.geminiModel);
  const res = await withAiTimeout(ai.models.generateContent({
    model: cfg.geminiModel,
    contents: [{ role: "user", parts: [{ text: prompt }, { inlineData: { mimeType, data: buffer.toString("base64") } }] }],
  }));
  return (res.text ?? "").trim();
}

export async function testAiConnection(provider: string, apiKey: string, model?: string): Promise<string> {
  if (provider === "openrouter") {
    const text = await openRouterChat(apiKey, model || "openrouter/free", [
      { role: "user", content: "Balas satu kata: valid" },
    ]);
    return text.trim() || "(balasan kosong)";
  }
  const ai = client(apiKey);
  const res = await withAiTimeout(ai.models.generateContent({
    model: model || (await getSettings()).geminiModel,
    contents: "Balas satu kata: valid",
  }));
  return (res.text ?? "").trim() || "(balasan kosong)";
}

export async function testGeminiKey(apiKey: string): Promise<string> {
  return testAiConnection("gemini", apiKey);
}
