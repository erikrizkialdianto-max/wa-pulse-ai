import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";

const schema = z.object({ periode: z.string().regex(/^\d{4}-\d{2}$/) });

/**
 * Tombol Sync di halaman KPI: memicu CakraHR mengirim ulang KPI periode
 * terpilih ke WA-Pulse (POST /api/kpi-sync di CakraHR, Bearer KPI_SYNC_TOKEN).
 * Base URL CakraHR dari env CAKRAHR_API_URL (default lokal 127.0.0.1:8000).
 */
export async function POST(req: Request) {
  const denied = await requireApiAuth(req);
  if (denied) return denied;

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Periode tidak valid (format YYYY-MM)." }, { status: 400 });
  }

  const base = (process.env.CAKRAHR_API_URL || "http://127.0.0.1:8000").replace(/\/$/, "");
  const token = process.env.KPI_SYNC_TOKEN || "";
  if (!token) {
    return NextResponse.json(
      { ok: false, error: "KPI_SYNC_TOKEN belum diatur di WA-Pulse (.env)." },
      { status: 503 },
    );
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 120_000);
    let res: Response;
    try {
      res = await fetch(`${base}/api/kpi-sync`, {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ periode: parsed.data.periode }),
      });
    } finally {
      clearTimeout(timer);
    }
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      return NextResponse.json(
        { ok: false, error: String(body.error ?? `CakraHR menolak (${res.status})`) },
        { status: 502 },
      );
    }
    return NextResponse.json({ ok: true, periode: parsed.data.periode, results: body.results ?? [] });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: `Tidak dapat menghubungi CakraHR di ${base}: ${e instanceof Error ? e.message : "gagal"}` },
      { status: 502 },
    );
  }
}
