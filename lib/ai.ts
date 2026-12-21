import { GoogleGenAI, Type } from "@google/genai";
import { getSettings } from "@/lib/settings";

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
): Promise<string> {
  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.2,
      ...(jsonObject ? { response_format: { type: "json_object" } } : {}),
    }),
  });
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

export async function summarizeStructured(params: {
  messages: Array<{ senderName: string; senderNumber: string; content: string; aiVisionNote?: string | null; mediaUrl?: string | null; timestamp: Date }>;
  systemPrompt: string;
  groupName: string;
}): Promise<SummaryRow[]> {
  const cfg = await getSettings();

  const grouped = new Map<string, typeof params.messages>();
  for (const m of params.messages) {
    const key = m.senderName || m.senderNumber || "anon";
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
      return `${sender}:\n${lines.join("\n")}`;
    })
    .join("\n\n");

  if (cfg.aiProvider === "openrouter") {
    if (!cfg.openRouterApiKey) throw new Error("OPENROUTER_API_KEY belum diatur di Settings.");
    const system = `${params.systemPrompt}\n\nBalas HANYA JSON array valid berisi objek {waktu, penjual, item, spesifikasi, harga, media}. Tanpa teks lain.`;
    const call = (jsonObject: boolean) =>
      openRouterChat(cfg.openRouterApiKey, cfg.openRouterModel, [
        { role: "system", content: system },
        { role: "user", content: `Grup: ${params.groupName}\n\nPercakapan:\n${transcript}` },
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
    const match = text.match(/\[[\s\S]*\]/);
    if (!match) return [];
    const parsed = JSON.parse(match[0]) as SummaryRow[];
    return Array.isArray(parsed) ? parsed : [];
  }

  if (!cfg.geminiApiKey) throw new Error("GEMINI_API_KEY belum diatur di Settings.");
  const ai = client(cfg.geminiApiKey);
  const res = await ai.models.generateContent({
    model: cfg.geminiModel,
    contents: `Grup: ${params.groupName}\n\n${params.systemPrompt}\n\nPercakapan:\n${transcript}`,
    config: { responseMimeType: "application/json", responseSchema: SUMMARY_SCHEMA },
  });

  const text = res.text ?? "[]";
  const parsed = JSON.parse(text) as SummaryRow[];
  return Array.isArray(parsed) ? parsed : [];
}

export async function analyzeMediaWithVision(buffer: Buffer, mimeType: string): Promise<string> {
  const cfg = await getSettings();
  const isAudio = mimeType.startsWith("audio/");
  const prompt = isAudio
    ? "Transkripsikan audio ini persis seperti yang diucapkan, dalam Bahasa Indonesia bila itu bahasanya. Balas hanya teks transkripsinya."
    : "Deskripsikan media ini secara faktual dan singkat dalam Bahasa Indonesia: objek utama, merek/tipe, warna, teks atau plat nomor yang terbaca. Bila ini video, transkripsikan juga ucapan yang terdengar.";
  if (cfg.aiProvider === "openrouter") {
    if (!cfg.openRouterApiKey) throw new Error("OPENROUTER_API_KEY belum diatur di Settings.");
    if (!mimeType.startsWith("image/")) {
      throw new Error("Media audio/video tidak didukung jalur OpenRouter; gunakan provider Gemini untuk transkripsi audio/video.");
    }
    return openRouterChat(cfg.openRouterApiKey, cfg.openRouterModel, [
      {
        role: "user",
        content: [
          { type: "text", text: prompt },
          { type: "image_url", image_url: { url: `data:${mimeType};base64,${buffer.toString("base64")}` } },
        ],
      },
    ]);
  }
  if (!cfg.geminiApiKey) throw new Error("GEMINI_API_KEY belum diatur di Settings.");
  const ai = client(cfg.geminiApiKey);
  const res = await ai.models.generateContent({
    model: cfg.geminiModel,
    contents: [{ role: "user", parts: [{ text: prompt }, { inlineData: { mimeType, data: buffer.toString("base64") } }] }],
  });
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
  const res = await ai.models.generateContent({
    model: model || (await getSettings()).geminiModel,
    contents: "Balas satu kata: valid",
  });
  return (res.text ?? "").trim() || "(balasan kosong)";
}

export async function testGeminiKey(apiKey: string): Promise<string> {
  return testAiConnection("gemini", apiKey);
}
