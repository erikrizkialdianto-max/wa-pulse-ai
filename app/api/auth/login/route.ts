import { NextResponse } from "next/server";

/**
 * Login password admin DINONAKTIFKAN permanen (keputusan pemilik).
 * Satu-satunya jalan masuk dashboard adalah QR:
 * - Lokal: pairing Baileys (gerbang QR di layout)
 * - Cloud: penukaran token QR di POST /api/auth/qr-login
 */
export async function POST() {
  return NextResponse.json(
    { ok: false, error: "Login password dinonaktifkan. Masuk lewat QR." },
    { status: 410 },
  );
}
