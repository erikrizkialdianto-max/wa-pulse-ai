import { NextResponse } from "next/server";

export async function POST() {
  return NextResponse.json(
    { ok: true },
    { headers: { "Set-Cookie": "wa_token=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0" } },
  );
}
