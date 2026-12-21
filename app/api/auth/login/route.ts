import { NextResponse } from "next/server";
import { z } from "zod";
import { dashboardToken, loginCookieHeader } from "@/lib/auth";
import { sha256Hex } from "@/lib/crypto";

const schema = z.object({ username: z.string().min(1), password: z.string().min(1) });

export async function POST(req: Request) {
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Username dan kata sandi wajib diisi." }, { status: 400 });

  const adminUser = process.env.ADMIN_USER || "admin";
  const adminPassword = process.env.ADMIN_PASSWORD || "";
  const ok =
    parsed.data.username === adminUser &&
    Boolean(adminPassword) &&
    sha256Hex(parsed.data.password) === sha256Hex(adminPassword);

  if (!ok) return NextResponse.json({ ok: false, error: "Username atau kata sandi salah." }, { status: 401 });

  void dashboardToken;
  return NextResponse.json(
    { ok: true },
    { headers: { "Set-Cookie": loginCookieHeader() } },
  );
}
