export interface ChatContextReport {
  groupName: string;
  createdAt: Date;
  conclusion?: string | null;
  markdownSummary: string;
}

import { displaySenderName } from "@/lib/message-grouping";

export interface ChatContextMessage {
  groupName?: string;
  senderName: string;
  senderNumber?: string;
  content: string;
  aiVisionNote?: string | null;
  timestamp: Date;
}

/**
 * Konteks data aplikasi untuk chatbot (fungsi murni, teruji):
 * laporan rangkuman terakhir + pesan percakapan sumbernya.
 * Dibatasi panjangnya agar hemat token — data terbaru didahulukan pemanggil.
 */
export function buildChatContext(reports: ChatContextReport[], messages: ChatContextMessage[], relevantMessages: ChatContextMessage[] = []): string {
  const reportBlocks = reports.slice(0, 5).map((r) => {
    const body = (r.conclusion?.trim() || r.markdownSummary || "").slice(0, 1500);
    const when = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(r.createdAt);
    return `[Laporan ${r.groupName} — ${when}]\n${body}`;
  });

  const messageLines = messages.slice(0, 40).map((m) => {
    const time = new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(m.timestamp);
    const note = m.aiVisionNote ? ` [isi media: ${m.aiVisionNote}]` : "";
    const prefix = m.groupName ? `${m.groupName} · ` : "";
    return `- ${time} ${prefix}${displaySenderName(m.senderName, m.senderNumber, m.groupName)}: ${m.content.slice(0, 200)}${note}`;
  });

  const relevantLines = relevantMessages.slice(0, 40).map((m) => {
    const time = new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(m.timestamp);
    const note = m.aiVisionNote ? ` [isi media: ${m.aiVisionNote}]` : "";
    const prefix = m.groupName ? `${m.groupName} · ` : "";
    return `- ${time} ${prefix}${displaySenderName(m.senderName, m.senderNumber, m.groupName)}: ${m.content.slice(0, 200)}${note}`;
  });

  if (!reportBlocks.length && !messageLines.length && !relevantLines.length) {
    return "(belum ada data rangkuman maupun pesan di aplikasi)";
  }

  const sections = [
    "HASIL RANGKUMAN AI TERAKHIR:",
    reportBlocks.join("\n\n") || "(belum ada laporan)",
    "",
    "PESAN PERCAKAPAN TERBARU:",
    messageLines.join("\n") || "(tidak ada pesan)",
  ];
  if (relevantLines.length) {
    sections.push("", "PESAN RELEVAN DENGAN PERTANYAAN:", relevantLines.join("\n"));
  }
  return sections.join("\n");
}
