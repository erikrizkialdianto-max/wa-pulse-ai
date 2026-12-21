import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { testR2Upload } from "@/lib/storage";

export async function POST(req: Request) {
  const denied = await requireApiAuth(req);
  if (denied) return denied;
  try {
    const key = await testR2Upload();
    return NextResponse.json({ ok: true, key });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Tes R2 gagal" }, { status: 400 });
  }
}
