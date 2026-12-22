/**
 * Normalisasi penerima laporan WhatsApp.
 * Input pengguna boleh nomor polos lokal (08123456789) — disimpan sebagai
 * JID internasional (628123456789@s.whatsapp.net). JID grup/lid apa adanya.
 */
export function normalizeRecipient(raw: string | null | undefined): string | null {
  const value = raw?.trim() ?? "";
  if (!value) return null;
  if (value.endsWith("@g.us") || value.endsWith("@lid") || value.endsWith("@s.whatsapp.net")) {
    return value;
  }
  const digits = value.replace(/\D/g, "");
  if (!digits) return null;
  const intl = digits.startsWith("62") ? digits : digits.startsWith("0") ? `62${digits.slice(1)}` : `62${digits}`;
  return `${intl}@s.whatsapp.net`;
}

/** Bentuk tampil di kolom input: JID tersimpan → nomor lokal polos (08…). */
export function toPlainPhoneInput(stored: string | null | undefined): string {
  if (!stored) return "";
  if (stored.endsWith("@g.us") || stored.endsWith("@lid")) return stored;
  const digits = stored.replace(/\D/g, "");
  return digits.startsWith("62") ? `0${digits.slice(2)}` : digits;
}
