import { NextResponse } from "next/server";
import { logoutBaileys } from "@/lib/whatsapp/baileys-service";

export async function POST() {
  // Logout dashboard = ikut keluar dari WhatsApp: perangkat tertaut
  // diputus (logoutBaileys) supaya gerbang QR tidak otomatis membuka
  // dashboard lagi dengan sesi yang masih tertaut. Di cloud/Vercel
  // tidak ada soket Baileys — panggilan ini no-op yang aman.
  await logoutBaileys().catch(() => null);
  return NextResponse.json(
    { ok: true },
    { headers: { "Set-Cookie": "wa_token=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0" } },
  );
}
