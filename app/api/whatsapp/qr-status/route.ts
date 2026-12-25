import { NextResponse } from "next/server";
import { getQrGateState, hasQrPreauth, issueQrPreauth } from "@/lib/qr-gate";

export async function GET(req: Request) {
  const state = await getQrGateState();
  const res = NextResponse.json(state);
  // Browser yang menunggu QR (belum connected) menerima pra-cookie.
  // Nantinya hanya pemegang pra-cookie yang terbit sebelum pairing
  // selesai yang boleh menukar sesi menjadi cookie login wa_token —
  // lihat POST /api/auth/qr-claim.
  if (state.state !== "connected") {
    const preauth = req.headers.get("cookie")?.match(/wa_preauth=([^;]+)/)?.[1];
    if (!hasQrPreauth(preauth)) {
      res.headers.set(
        "Set-Cookie",
        `wa_preauth=${issueQrPreauth()}; HttpOnly; Path=/; SameSite=Lax; Max-Age=1800`,
      );
    }
  }
  return res;
}
