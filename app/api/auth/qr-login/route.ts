import { NextResponse } from "next/server";
import { z } from "zod";
import { loginCookieHeader } from "@/lib/auth";
import { verifyCloudLoginToken } from "@/lib/cloud-qr";

const schema = z.object({ token: z.string().min(1) });

export async function POST(req: Request) {
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success || !verifyCloudLoginToken(parsed.data.token)) {
    return NextResponse.json({ ok: false, error: "QR login tidak valid atau kedaluwarsa." }, { status: 401 });
  }

  return NextResponse.json(
    { ok: true },
    { headers: { "Set-Cookie": loginCookieHeader() } },
  );
}
