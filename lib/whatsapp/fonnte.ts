export interface FonnteSendResult {
  ok: boolean;
  status: number;
  body: unknown;
}

/** Normalisasi nomor Indonesia ke format internasional untuk Fonnte. */
export function normalizePhoneTarget(raw: string): string {
  const value = raw.trim();
  if (value.endsWith("@g.us") || value.endsWith("@lid")) return value;
  const digits = value.replace(/\D/g, "");
  if (digits.startsWith("62")) return digits;
  if (digits.startsWith("0")) return `62${digits.slice(1)}`;
  return `62${digits}`;
}

/**
 * Kirim pesan lewat Fonnte.
 * POST https://api.fonnte.com/send — header Authorization: <device token>
 * (tanpa awalan Bearer), body form: target, message, delay (detik), countryCode.
 */
export async function sendFonnteText(params: {
  token: string;
  target: string;
  message: string;
  delaySeconds?: number;
}): Promise<FonnteSendResult> {
  const form = new FormData();
  form.set("target", params.target);
  form.set("message", params.message);
  form.set("countryCode", "62");
  if (params.delaySeconds) form.set("delay", String(Math.max(0, Math.round(params.delaySeconds))));

  const res = await fetch("https://api.fonnte.com/send", {
    method: "POST",
    headers: { Authorization: params.token },
    body: form,
  });
  const body = await res.json().catch(() => null);
  const ok = res.ok && (body as { status?: boolean } | null)?.status !== false;
  return { ok, status: res.status, body };
}

export async function getFonnteDevices(token: string): Promise<unknown> {
  const res = await fetch("https://api.fonnte.com/get-devices", {
    method: "POST",
    headers: { Authorization: token },
  });
  return res.json().catch(() => ({ status: false, httpStatus: res.status }));
}
