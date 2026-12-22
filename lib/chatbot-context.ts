export interface ChatContextReport {
  groupName: string;
  createdAt: Date;
  conclusion?: string | null;
  markdownSummary: string;
}

export interface ChatContextMessage {
  groupName?: string;
  senderName: string;
  content: string;
  aiVisionNote?: string | null;
  timestamp: Date;
}

/**
 * Konteks data aplikasi untuk chatbot (fungsi murni, teruji):
 * laporan rangkuman terakhir + pesan percakapan sumbernya.
 * Dibatasi panjangnya agar hemat token — data terbaru didahulukan pemanggil.
 */
export function buildChatContext(reports: ChatContextReport[], messages: ChatContextMessage[]): string {
  const reportBlocks = reports.slice(0, 5).map((r) => {
    const body = (r.conclusion?.trim() || r.markdownSummary || "").slice(0, 1500);
    const when = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(r.createdAt);
    return `[Laporan ${r.groupName} — ${when}]\n${body}`;
  });

  const messageLines = messages.slice(0, 40).map((m) => {
    const time = new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(m.timestamp);
    const note = m.aiVisionNote ? ` [isi media: ${m.aiVisionNote}]` : "";
    const prefix = m.groupName ? `${m.groupName} · ` : "";
    return `- ${time} ${prefix}${m.senderName}: ${m.content.slice(0, 200)}${note}`;
  });

  if (!reportBlocks.length && !messageLines.length) {
    return "(belum ada data rangkuman maupun pesan di aplikasi)";
  }

  return [
    "HASIL RANGKUMAN AI TERAKHIR:",
    reportBlocks.join("\n\n") || "(belum ada laporan)",
    "",
    "PESAN PERCAKAPAN TERBARU:",
    messageLines.join("\n") || "(tidak ada pesan)",
  ].join("\n");
}
