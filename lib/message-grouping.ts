export interface GroupableMessage {
  senderName: string;
  senderNumber: string;
  content: string;
  aiVisionNote?: string | null;
  mediaUrl?: string | null;
  timestamp: Date;
}

/**
 * Gabungkan pesan beruntun dari pengirim yang sama dalam jendela waktu
 * singkat (default 120 detik dari pesan terakhir di kelompok itu) menjadi
 * satu konteks utuh — pola khas grup jual-beli: foto dulu, spesifikasi
 * menyusul, harga terakhir. Pesan di DB tidak diubah; penggabungan hanya
 * untuk input AI agar unit/harga/media tidak terpecah antar baris.
 */
export function mergeConsecutiveMessages<T extends GroupableMessage>(
  messages: T[],
  windowSeconds = 120,
): T[] {
  const merged: T[] = [];
  let lastOfGroup: Date | null = null;

  for (const message of messages) {
    const prev = merged[merged.length - 1];
    const sameSender = Boolean(
      prev &&
        (prev.senderNumber
          ? prev.senderNumber === message.senderNumber
          : prev.senderName === message.senderName),
    );
    const withinWindow = Boolean(
      lastOfGroup && Math.abs(message.timestamp.getTime() - lastOfGroup.getTime()) <= windowSeconds * 1000,
    );

    if (prev && sameSender && withinWindow) {
      prev.content = [prev.content, message.content].filter(Boolean).join("\n");
      if (message.aiVisionNote) {
        prev.aiVisionNote = [prev.aiVisionNote, message.aiVisionNote].filter(Boolean).join(" ");
      }
      prev.mediaUrl = prev.mediaUrl ?? message.mediaUrl ?? null;
    } else {
      merged.push({ ...message });
    }
    lastOfGroup = message.timestamp;
  }

  return merged;
}

/** Estimasi kasar token dari panjang teks (4 karakter ≈ 1 token). */
export function estimateTokens(messages: Array<{ content: string; aiVisionNote?: string | null }>): number {
  const chars = messages.reduce((sum, m) => sum + m.content.length + (m.aiVisionNote?.length ?? 0), 0);
  return Math.ceil(chars / 4);
}

/**
 * Label pengirim yang aman tampil: nama asli bila ada; nomor pengirim
 * bila tidak ada nama; tetapi JID grup (format "12345-67890") tidak
 * pernah ditampilkan sebagai pengirim — pesan lama hasil history-sync
 * yang pengirimnya tidak tercatat ditampilkan sebagai "Anggota grup".
 */
export function displaySenderName(
  senderName: string | null | undefined,
  senderNumber: string | null | undefined,
  groupName?: string | null,
): string {
  // ID grup dua format: lama "628xxx-1535704102", baru "120363..." (@g.us)
  const looksLikeGroupJid = (value: string): boolean =>
    /^\d+-\d+$/.test(value.trim()) || /^120363\d+$/.test(value.trim());
  const fallback = groupName?.trim() ? groupName.trim() : "Anggota grup";
  const name = (senderName ?? "").trim();
  if (name && !looksLikeGroupJid(name)) return name;
  const number = (senderNumber ?? "").trim();
  if (number && !looksLikeGroupJid(number)) return number;
  return fallback;
}
