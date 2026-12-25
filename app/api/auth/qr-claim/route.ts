import { NextResponse } from "next/server";
import { loginCookieHeader } from "@/lib/auth";
import { consumeQrPreauthBeforeConnect, getQrGateState } from "@/lib/qr-gate";

/**
 * Penukaran sesi QR lokal menjadi cookie login wa_token. Hanya browser
 * pemegang wa_preauth yang diterbitkan SEBELUM pairing selesai (ia yang
 * menampilkan QR dan menyaksikan scan) yang boleh klaim — connected
 * semata tidak lagi memberi akses ke browser mana pun yang membuka URL.
 */
export async function POST(req: Request) {
  const gate = await getQrGateState();
  if (gate.state !== "connected") {
    return NextResponse.json(
      { ok: false, error: "Sesi WhatsApp belum terhubung." },
      { status: 401 },
    );
  }
  const preauth = req.headers.get("cookie")?.match(/wa_preauth=([^;]+)/)?.[1];
  if (!consumeQrPreauthBeforeConnect(preauth)) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Browser ini tidak memulai sesi QR. Tunggu QR tampil di sini lalu pindai, atau putuskan sesi WhatsApp untuk mulai dari QR baru.",
      },
      { status: 401 },
    );
  }
  return NextResponse.json(
    { ok: true },
    { headers: { "Set-Cookie": loginCookieHeader() } },
  );
}
