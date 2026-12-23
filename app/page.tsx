import { connection } from "next/server";
import { redirect } from "next/navigation";

// Route redirect murni: blokir render per-request daripada gagal validasi
// prerender (disarankan docs blocking-prerender-dynamic untuk kasus ini).
export const instant = false;

export default async function HomePage() {
  // Tujuan redirect (dashboard) dirender per-request; samakan di sini
  // agar validasi prerender segmen redirect tidak gagal.
  await connection();
  redirect("/overview");
}
