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
  if (!cfg.geminiApiKey) throw new Error("GEMINI_API_KEY belum diatur di Settings.");
  const ai = client(cfg.geminiApiKey);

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
  if (!cfg.geminiApiKey) throw new Error("GEMINI_API_KEY belum diatur di Settings.");
  const ai = client(cfg.geminiApiKey);
  const isAudio = mimeType.startsWith("audio/");
  const prompt = isAudio
    ? "Transkripsikan audio ini persis seperti yang diucapkan, dalam Bahasa Indonesia bila itu bahasanya. Balas hanya teks transkripsinya."
    : "Deskripsikan media ini secara faktual dan singkat dalam Bahasa Indonesia: objek utama, merek/tipe, warna, teks atau plat nomor yang terbaca. Bila ini video, transkripsikan juga ucapan yang terdengar.";
  const res = await ai.models.generateContent({
    model: cfg.geminiModel,
    contents: [{ role: "user", parts: [{ text: prompt }, { inlineData: { mimeType, data: buffer.toString("base64") } }] }],
  });
  return (res.text ?? "").trim();
}

export async function testGeminiKey(apiKey: string): Promise<string> {
  const ai = client(apiKey);
  const res = await ai.models.generateContent({
    model: (await getSettings()).geminiModel,
    contents: "Balas satu kata: valid",
  });
  return (res.text ?? "").trim() || "(balasan kosong)";
}
