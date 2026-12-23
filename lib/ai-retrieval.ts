import { db } from "@/lib/db";
import { normalizeSearchText } from "@/lib/ai-index";

/**
 * Retrieval lokal (/aiapp hybrid): TF-IDF + cakupan IDF + frasa persis.
 * Jalur default chatbot TIDAK memanggil API model eksternal; jawaban
 * disusun ekstraktif dari chunk teratas dengan sitasi id-record.
 */

const STOPWORDS = new Set([
  "apa", "yang", "dan", "ada", "siapa", "itu", "ini", "untuk", "dari", "dengan",
  "atau", "juga", "saya", "kamu", "dia", "mereka", "grup", "pesan", "the", "is",
  "are", "what", "who", "when", "where", "does", "did", "tell", "tentang",
  "di", "ke", "pada", "adalah", "ada", "ya", "dong", "kak", "mas", "bang",
]);

export function tokenize(text: string): string[] {
  return (normalizeSearchText(text).match(/[a-z0-9]{2,}/g) ?? []).filter((t) => !STOPWORDS.has(t));
}

export interface ChunkLike {
  id: string;
  sourceType: string;
  sourceId: string;
  reportId: string | null;
  groupJid: string;
  senderLabel: string;
  timestamp: Date | null;
  text: string;
  searchText: string;
}

export interface ScoredChunk {
  chunk: ChunkLike;
  score: number;
  coverage: number;
  matchedTerms: number;
}

export function buildIdf(chunks: ChunkLike[]): Map<string, number> {
  const df = new Map<string, number>();
  for (const c of chunks) {
    for (const term of new Set(tokenize(c.searchText))) {
      df.set(term, (df.get(term) ?? 0) + 1);
    }
  }
  const idf = new Map<string, number>();
  const n = chunks.length;
  for (const [term, count] of df) {
    idf.set(term, Math.log((n + 1) / (count + 0.5)) + 1);
  }
  return idf;
}

/** Skor hibrid lokal: 0.65×cosine TF-IDF + 0.25×cakupan IDF + bonus frasa/pengirim. */
export function scoreChunks(chunks: ChunkLike[], question: string): ScoredChunk[] {
  const idf = buildIdf(chunks);
  const qTerms = tokenize(question);
  if (!qTerms.length || !chunks.length) return [];
  const qCounts = new Map<string, number>();
  for (const t of qTerms) qCounts.set(t, (qCounts.get(t) ?? 0) + 1);
  const qVec = new Map<string, number>();
  let qNormSq = 0;
  for (const [t, c] of qCounts) {
    const w = c * (idf.get(t) ?? Math.log(chunks.length + 1) + 1);
    qVec.set(t, w);
    qNormSq += w * w;
  }
  const qNorm = Math.sqrt(qNormSq) || 1;
  const totalQIdf = [...qVec.values()].reduce((a, b) => a + b, 0) || 1;
  const phrase = normalizeSearchText(question);

  const scored: ScoredChunk[] = [];
  for (const chunk of chunks) {
    const dCounts = new Map<string, number>();
    for (const t of tokenize(chunk.searchText)) dCounts.set(t, (dCounts.get(t) ?? 0) + 1);
    let dot = 0;
    let dNormSq = 0;
    let coveredIdf = 0;
    for (const [t, c] of dCounts) {
      const w = c * (idf.get(t) ?? 1);
      dNormSq += w * w;
      const qw = qVec.get(t);
      if (qw !== undefined) {
        dot += qw * w;
        coveredIdf += idf.get(t) ?? 1;
      }
    }
    const cosine = dot / (qNorm * (Math.sqrt(dNormSq) || 1));
    const coverage = coveredIdf / totalQIdf;
    const matchedTerms = qTerms.filter((t) => dCounts.has(t)).length;
    const phraseBonus = phrase.length >= 4 && chunk.searchText.includes(phrase) ? 1 : 0;
    const senderTokens = new Set(tokenize(chunk.senderLabel));
    const senderBonus = qTerms.some((t) => senderTokens.has(t)) ? 1 : 0;
    const score = 0.65 * cosine + 0.25 * coverage + 0.05 * phraseBonus + 0.05 * senderBonus;
    if (score > 0) scored.push({ chunk, score, coverage, matchedTerms });
  }
  return scored.sort((a, b) => b.score - a.score);
}

export interface GateResult {
  ok: boolean;
  reason: string;
}

/** Answerability gate (padanan onprem-ai periksa): bukti kurang → abstain. */
export function evaluateGate(scored: ScoredChunk[]): GateResult {
  if (!scored.length) return { ok: false, reason: "TIDAK_ADA_DATA" };
  const top = scored[0];
  // Bukti dianggap cukup bila skor kuat, atau cakupan istilah tinggi
  // dari sedikitnya dua kata kunci (satu kata kebetulan tidak cukup).
  if (top.score >= 0.2) return { ok: true, reason: "OK" };
  if (top.coverage >= 0.5 && top.matchedTerms >= 2) return { ok: true, reason: "OK" };
  if (top.coverage >= 0.99 && top.matchedTerms >= 1 && top.score >= 0.12) return { ok: true, reason: "OK" };
  return { ok: false, reason: "BUKTI_KURANG" };
}

export function isNumericQuestion(question: string): boolean {
  return /\b(berapa|total|jumlah|rata-?rata|terbanyak|terlaris|termahal|termurah|semua harga)\b/i.test(question);
}

/** Parse harga teks ("Rp14,5jt", "Rp 8.500.000", "9 juta") menjadi angka — kode, bukan model. */
export function parseRupiah(value: string): number | null {
  const lower = value.toLowerCase();
  const match = lower.replace(/\./g, "").match(/(\d+(?:[.,]\d+)?)/);
  if (!match) return null;
  let num = parseFloat(match[1].replace(",", "."));
  if (!Number.isFinite(num)) return null;
  if (/jt|juta/.test(lower)) num *= 1_000_000;
  else if (/rb|ribu/.test(lower)) num *= 1_000;
  return Math.round(num);
}

export async function retrieveChunks(
  question: string,
  groupJid?: string,
  take = 8,
): Promise<ScoredChunk[]> {
  const chunks = await db.aiChunk.findMany({
    where: groupJid ? { groupJid } : {},
    orderBy: { timestamp: "desc" },
    take: 5000,
  });
  return scoreChunks(chunks, question).slice(0, take);
}

/**
 * Veto akhir DB (padanan acl.veto_akhir): sumber terpilih diverifikasi
 * ulang — masih ada, dalam cakupan grup, dan laporan tidak basi.
 */
export async function vetoChunks(
  scored: ScoredChunk[],
  groupJid?: string,
): Promise<ScoredChunk[]> {
  const kept: ScoredChunk[] = [];
  const messageIds = scored.filter((s) => s.chunk.sourceType === "message").map((s) => s.chunk.sourceId);
  const reportIds = [...new Set(scored.map((s) => s.chunk.reportId).filter((v): v is string => Boolean(v)))];

  const messages = messageIds.length
    ? await db.messageLog.findMany({ where: { id: { in: messageIds } }, select: { id: true, groupJid: true } })
    : [];
  const messageOk = new Map(messages.map((m) => [m.id, m.groupJid]));

  const reports = reportIds.length
    ? await db.summaryReport.findMany({
        where: { id: { in: reportIds } },
        select: { id: true, aiStatus: true, group: { select: { groupJid: true } } },
      })
    : [];
  const reportOk = new Map(reports.map((r) => [r.id, r]));

  for (const s of scored) {
    const c = s.chunk;
    if (groupJid && c.groupJid !== groupJid) continue;
    if (c.sourceType === "message") {
      const gj = messageOk.get(c.sourceId);
      if (!gj || (groupJid && gj !== groupJid)) continue;
    } else if (c.sourceType === "report_section") {
      const rep = c.reportId ? reportOk.get(c.reportId) : undefined;
      if (!rep || rep.aiStatus === "basi") continue;
      if (groupJid && rep.group.groupJid !== groupJid) continue;
    }
    kept.push(s);
  }
  return kept;
}

function citation(s: ScoredChunk): string {
  const time = s.chunk.timestamp
    ? new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit" }).format(s.chunk.timestamp)
    : "";
  return `[${s.chunk.sourceType}:${s.chunk.sourceId}${time ? ` ${time}` : ""}]`;
}

/** Jawaban ekstraktif lokal dari chunk teratas, dengan sitasi per sumber. */
export function buildLocalAnswer(scored: ScoredChunk[]): string {
  const lines = scored.slice(0, 4).map((s) => {
    const snippet = s.chunk.text.replace(/\s+/g, " ").trim().slice(0, 220);
    return `- ${s.chunk.senderLabel || "Anggota grup"}: ${snippet} ${citation(s)}`;
  });
  return `Berdasarkan data tersimpan, berikut bukti yang relevan:\n${lines.join("\n")}`;
}
