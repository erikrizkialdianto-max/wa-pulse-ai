import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyInboxSignature } from "@/lib/inbox-bridge";
import { sendInternalText } from "@/lib/whatsapp/baileys-service";

const schema = z.object({
  phone: z.string().min(8).max(20),
  text: z.string().min(1).max(4000),
});

/**
 * POST /api/inbox/send — CakraInbox membalas prospek lewat soket WaPulse.
 * Auth: HMAC header X-Inbox-Signature atas body mentah (INBOX_BRIDGE_SECRET).
 */
export async function POST(req: Request) {
  const secret = process.env.INBOX_BRIDGE_SECRET || "";
  const raw = await req.text().catch(() => "");
  if (!verifyInboxSignature(secret, raw, req.headers.get("x-inbox-signature"))) {
    return NextResponse.json({ ok: false, error: "Signature tidak valid" }, { status: 401 });
  }
  let parsed: z.infer<typeof schema>;
  try {
    parsed = schema.parse(JSON.parse(raw));
  } catch {
    return NextResponse.json({ ok: false, error: "Body tidak valid" }, { status: 400 });
  }
  try {
    await sendInternalText(parsed.phone, parsed.text);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "Gagal mengirim pesan" },
      { status: 502 },
    );
  }
}
