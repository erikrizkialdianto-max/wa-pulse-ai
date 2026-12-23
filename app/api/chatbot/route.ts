import { NextResponse } from "next/server";
import { z } from "zod";
import { chatWithContext } from "@/lib/ai";
import {
  buildLocalAnswer,
  evaluateGate,
  isNumericQuestion,
  parseRupiah,
  retrieveChunks,
  vetoChunks,
} from "@/lib/ai-retrieval";
import { getApiScope } from "@/lib/auth";
import { buildChatContext } from "@/lib/chatbot-context";
import { checkRateLimit, clientIp, recordAttempt } from "@/lib/rate-limit";
import { recordAiAudit } from "@/lib/repositories/ai-audit";
import { findGroupWithSession } from "@/lib/repositories/groups";
import { getChatAggregates, listRecentMessages, searchMessagesByTerms } from "@/lib/repositories/messages";
import { listReports } from "@/lib/repositories/reports";

const schema = z.object({
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().trim().min(1).max(4000) }))
    .min(1)
    .max(40),
  groupId: z.string().optional(),
});

/**
 * Chatbot dashboard (/aiapp hybrid): jalur default 100% LOKAL tanpa
 * panggilan API model eksternal — retrieval chunk dari PostgreSQL,
 * answerability gate, veto DB, lalu jawaban ekstraktif bersitasi.
 * Angka dijawab dari query agregat (kode), bukan model.
 * Mode LLM lama hanya aktif bila env AI_QA_MODE=llm.
 * Bukan bot WA — tidak membalas apa pun di WhatsApp.
 */
export async function POST(req: Request) {
  const startedAt = Date.now();
  const scope = await getApiScope(req);
  if (!scope) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  const actor = scope === "chat" ? "api-key:chat" : "dashboard";

  const rateKey = `chat:${clientIp(req)}`;
  const gate = checkRateLimit(rateKey, 20, 60_000);
  if (!gate.allowed) {
    return NextResponse.json(
      { ok: false, error: `Chat terlalu cepat. Coba lagi dalam ${gate.retryAfterSec} detik.` },
      { status: 429, headers: { "Retry-After": String(gate.retryAfterSec) } },
    );
  }

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: parsed.error.issues[0]?.message || "Pesan tidak valid." }, { status: 400 });
  }
  recordAttempt(rateKey, 60_000);

  const question =
    [...parsed.data.messages].reverse().find((m) => m.role === "user")?.content ?? "";
  const audit = (outcome: "answered" | "not_found" | "blocked" | "gagal", reason?: string, sourceIds: string[] = [], topScore: number | null = null, mode = "extractive") =>
    recordAiAudit({
      channel: "chatbot",
      actor,
      question,
      outcome,
      reason,
      sourceIds,
      topScore,
      mode,
      latencyMs: Date.now() - startedAt,
    });

  let groupName: string | undefined;
  let groupJid: string | undefined;
  if (parsed.data.groupId) {
    const group = await findGroupWithSession(parsed.data.groupId);
    if (!group) {
      await audit("blocked", "GRUP_TIDAK_DITEMUKAN");
      return NextResponse.json({ ok: false, error: "Grup tidak ditemukan." }, { status: 404 });
    }
    groupName = group.groupName;
    groupJid = group.groupJid;
  } else if (scope === "chat") {
    await audit("blocked", "GROUP_WAJIB_UNTUK_SCOPE_CHAT");
    return NextResponse.json(
      { ok: false, error: "groupId wajib untuk API key cakupan chat." },
      { status: 400 },
    );
  }

  const useLlmMode = process.env.AI_QA_MODE === "llm";

  // --- Jalur numerik: dijawab query agregat, tanpa model ---
  if (!useLlmMode && isNumericQuestion(question)) {
    const [aggregates, reports] = await Promise.all([
      getChatAggregates(groupJid).catch(() => null),
      listReports({ groupId: parsed.data.groupId }, 50).catch(() => []),
    ]);
    const prices: number[] = [];
    for (const r of reports) {
      const rows = (r.structuredData ?? []) as unknown as Array<{ harga?: string }>;
      if (Array.isArray(rows)) {
        for (const row of rows) {
          const v = row.harga ? parseRupiah(row.harga) : null;
          if (v !== null) prices.push(v);
        }
      }
    }
    const fmt = (n: number) => `Rp${n.toLocaleString("id-ID")}`;
    const lines = [
      `Berdasarkan hitungan database${groupName ? ` untuk grup ${groupName}` : ""}:`,
      `- Total pesan tersimpan: ${aggregates?.totalMessages ?? 0}`,
      `- Total laporan ringkasan: ${aggregates?.totalReports ?? 0}`,
      `- Pengirim terbanyak: ${aggregates?.topSenders.map((t) => `${t.name} (${t.count} pesan)`).join(", ") || "-"}`,
    ];
    if (prices.length) {
      const sum = prices.reduce((a, b) => a + b, 0);
      lines.push(
        `- Harga terdata: ${prices.length} unit, total ${fmt(sum)}, rata-rata ${fmt(Math.round(sum / prices.length))}, termurah ${fmt(Math.min(...prices))}, termahal ${fmt(Math.max(...prices))}`,
      );
    } else {
      lines.push("- Harga terdata: belum ada harga yang tercatat pada laporan.");
    }
    const answer = lines.join("\n");
    await audit("answered", "ANGKA_QUERY");
    return NextResponse.json({ ok: true, answer, mode: "numeric" });
  }

  // --- Jalur lokal default: retrieval → gate → veto → jawaban ekstraktif ---
  if (!useLlmMode) {
    const retrieved = await retrieveChunks(question, groupJid, 8).catch(() => []);
    const gateResult = evaluateGate(retrieved);
    if (!gateResult.ok) {
      await audit("not_found", gateResult.reason, retrieved.map((s) => s.chunk.sourceId), retrieved[0]?.score ?? null);
      return NextResponse.json({
        ok: true,
        answer:
          gateResult.reason === "TIDAK_ADA_DATA"
            ? "Maaf, data tidak tersedia: indeks pencarian lokal masih kosong atau belum ada pesan yang cocok. Coba bangun ulang indeks lewat POST /api/ai-index/rebuild, atau ajukan pertanyaan lain."
            : "Maaf, bukti di data tersimpan belum cukup untuk menjawab pertanyaan itu. Saya tidak mengarang jawaban — coba kata kunci yang lebih spesifik (nama produk, pengirim, atau harga).",
        mode: "extractive",
        abstain: true,
        reason: gateResult.reason,
      });
    }

    const kept = await vetoChunks(retrieved, groupJid).catch(() => []);
    if (!kept.length) {
      await audit("blocked", "VETO_GAGAL", retrieved.map((s) => s.chunk.sourceId), retrieved[0]?.score ?? null);
      return NextResponse.json({
        ok: true,
        answer: "Maaf, sumber yang relevan tidak lagi tersedia atau sudah tidak segar di database, jadi saya tidak dapat menjawab dari data. Silakan proses ulang ringkasannya.",
        mode: "extractive",
        abstain: true,
        reason: "VETO_GAGAL",
      });
    }

    const answer = buildLocalAnswer(kept);
    await audit("answered", "OK", kept.map((s) => s.chunk.sourceId), kept[0]?.score ?? null);
    return NextResponse.json({ ok: true, answer, mode: "extractive" });
  }

  // --- Mode LLM (AI_QA_MODE=llm): alur lama berperisai yang sama ---
  const stopWords = new Set([
    "apa", "yang", "dan", "ada", "siapa", "itu", "ini", "untuk", "dari", "dengan",
    "atau", "juga", "saya", "kamu", "dia", "mereka", "grup", "pesan", "the", "is",
    "are", "what", "who", "when", "where", "does", "did", "tell", "tentang",
  ]);
  const searchTerms = [
    ...new Set(question.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []),
  ]
    .filter((term) => !stopWords.has(term))
    .slice(0, 6);

  const [reports, recent, relevant, aggregates] = await Promise.all([
    listReports({ groupId: parsed.data.groupId }, 5),
    listRecentMessages(40, groupJid),
    searchMessagesByTerms(searchTerms, groupJid, 30).catch(() => []),
    getChatAggregates(groupJid).catch(() => null),
  ]);
  const aggregatesBlock = aggregates
    ? [
        "ANGKA TERHITUNG SISTEM (dihitung server dari database, bukan perkiraan):",
        `- Total pesan tersimpan: ${aggregates.totalMessages}`,
        `- Total laporan ringkasan: ${aggregates.totalReports}`,
        `- Pengirim terbanyak: ${aggregates.topSenders.map((t) => `${t.name} (${t.count} pesan)`).join(", ") || "-"}`,
      ].join("\n")
    : "";

  const contextText = `${aggregatesBlock ? aggregatesBlock + "\n\n" : ""}${buildChatContext(
    reports.map((r) => ({
      groupName: r.group.groupName,
      createdAt: r.createdAt,
      conclusion: r.conclusion,
      markdownSummary: r.markdownSummary,
    })),
    [...recent].reverse().map((m) => ({
      groupName: m.groupConfig?.groupName,
      senderName: m.senderName,
      senderNumber: m.senderNumber,
      content: m.content,
      aiVisionNote: m.aiVisionNote,
      timestamp: m.timestamp,
    })),
    relevant.map((m) => ({
      groupName: m.groupConfig?.groupName,
      senderName: m.senderName,
      senderNumber: m.senderNumber,
      content: m.content,
      aiVisionNote: m.aiVisionNote,
      timestamp: m.timestamp,
    })),
  )}`;

  try {
    const answer = await chatWithContext({ history: parsed.data.messages.slice(-20), contextText, groupName });
    if (!answer) throw new Error("AI tidak menghasilkan jawaban.");
    await audit("answered", "OK", [], null, "llm");
    return NextResponse.json({ ok: true, answer, mode: "llm" });
  } catch (e) {
    await audit("gagal", "MODEL_GAGAL", [], null, "llm");
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "Chatbot gagal menjawab" },
      { status: 502 },
    );
  }
}
