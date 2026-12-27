import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { bridgeConfigured, bridgeRequest } from "@/lib/bridge";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireApiAuth(req);
  if (denied) return denied;
  const { id } = await params;
  const session = await db.session.findUnique({ where: { id } });
  if (!session) return NextResponse.json({ ok: false, error: "Sesi tidak ditemukan" }, { status: 404 });

  const configs = await db.groupConfig.findMany({
    where: { sessionId: id },
    orderBy: { groupName: "asc" },
    include: { _count: { select: { messages: true, reports: true } } },
  });

  let remoteGroups: Array<{ id: string; name: string; participants: number }> = [];
  if (session.bridgeSessionId && bridgeConfigured()) {
    const { json } = await bridgeRequest("GET", `/api/sessions/${session.bridgeSessionId}/groups`).catch(() => ({ json: null }));
    remoteGroups = (json?.groups ?? []) as typeof remoteGroups;
  }

  const merged = remoteGroups.map((g) => ({
    id: g.id,
    name: g.name || "Tanpa nama",
    groupJid: g.id,
    groupName: g.name || "Tanpa nama",
    participants: g.participants,
    configured: configs.some((c) => c.groupJid === g.id && c.isMonitored),
    config: configs.find((c) => c.groupJid === g.id) ?? null,
  }));
  const localOnly = configs.filter((c) => !remoteGroups.some((g) => g.id === c.groupJid));

  return NextResponse.json({
    groups: merged,
    configs: localOnly.length ? [...configs.filter((c) => localOnly.some((l) => l.id === c.id))] : configs,
    selectedGroupId: session.id ? (configs.find((c) => c.id) && (configs[0]?.groupJid ?? "")) : "",
  });
}
