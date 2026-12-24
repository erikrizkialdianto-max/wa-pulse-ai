import { NextResponse } from "next/server";
import { z } from "zod";
import { chatWithContext } from "@/lib/ai";
import { requireApiAuth } from "@/lib/auth";
import { buildChatContext } from "@/lib/chatbot-context";
import { checkRateLimit, clientIp, recordAttempt } from "@/lib/rate-limit";
import { findGroupWithSession } from "@/lib/repositories/groups";
import { buildSenderNameMap, resolveSenderDisplay } from "@/lib/repositories/contacts";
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
 * Chatbot dashboard: tanya-jawab AI atas konteks data aplikasi
 * (laporan rangkuman + pesan percakapan). Bukan bot WA — tidak membalas
 * apa pun di WhatsApp.
 */
export async function POST(req: Request) {
  const denied = await requireApiAuth(req);
  if (denied) return denied;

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

  let groupName: string | undefined;
  let groupJid: string | undefined;
  if (parsed.data.groupId) {
    const group = await findGroupWithSession(parsed.data.groupId);
    if (!group) {
      return NextResponse.json({ ok: false, error: "Grup tidak ditemukan." }, { status: 404 });
    }
    groupName = group.groupName;
    groupJid = group.groupJid;
  }

  const lastUserMessage =
    [...parsed.data.messages].reverse().find((m) => m.role === "user")?.content ?? "";
  const stopWords = new Set([
    "apa", "yang", "dan", "ada", "siapa", "itu", "ini", "untuk", "dari", "dengan",
    "atau", "juga", "saya", "kamu", "dia", "mereka", "grup", "pesan", "the", "is",
    "are", "what", "who", "when", "where", "does", "did", "tell", "tentang",
  ]);
  const searchTerms = [
    ...new Set(lastUserMessage.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []),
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

  const senderNameMap = await buildSenderNameMap().catch(() => new Map<string, string>());
  const resolveMsg = (m: { senderName: string; senderNumber: string }) =>
    resolveSenderDisplay(m.senderName, m.senderNumber, senderNameMap);

  const contextText = `${aggregatesBlock ? aggregatesBlock + "\n\n" : ""}${buildChatContext(
    reports.map((r) => ({
      groupName: r.group.groupName,
      createdAt: r.createdAt,
      conclusion: r.conclusion,
      markdownSummary: r.markdownSummary,
    })),
    [...recent].reverse().map((m) => ({
      groupName: m.groupConfig?.groupName,
      senderName: resolveMsg(m),
      senderNumber: m.senderNumber,
      content: m.content,
      aiVisionNote: m.aiVisionNote,
      timestamp: m.timestamp,
    })),
    relevant.map((m) => ({
      groupName: m.groupConfig?.groupName,
      senderName: resolveMsg(m),
      senderNumber: m.senderNumber,
      content: m.content,
      aiVisionNote: m.aiVisionNote,
      timestamp: m.timestamp,
    })),
  )}`;

  try {
    const answer = await chatWithContext({ history: parsed.data.messages.slice(-20), contextText, groupName });
    if (!answer) throw new Error("AI tidak menghasilkan jawaban.");
    return NextResponse.json({ ok: true, answer });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "Chatbot gagal menjawab" },
      { status: 502 },
    );
  }
}
