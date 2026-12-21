import {
  ensureBaileysStarted,
  getInternalGroups,
  getInternalSession,
  logoutBaileys,
  stopBaileys,
} from "@/lib/whatsapp/baileys-service";

/**
 * Jembatan internal WA-Pulse: dulu meneruskan HTTP ke proses terpisah di
 * port 3100, kini langsung ke layanan Baileys internal (storage/baileys-auth).
 * Tanda tangan dipertahankan agar pemanggil lama (qr-gate, scheduler,
 * Sessions) tidak berubah.
 */
export function bridgeConfigured(): boolean {
  return true;
}

export async function bridgeRequest(
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; json: any }> {
  const upper = method.toUpperCase();

  if (upper === "GET" && path === "/api/status") {
    void ensureBaileysStarted();
    return { status: 200, json: { sessions: [getInternalSession()] } };
  }

  if (upper === "POST" && path === "/api/sessions") {
    await ensureBaileysStarted();
    return { status: 201, json: { session: getInternalSession() } };
  }

  const groupsMatch = path.match(/^\/api\/sessions\/([^/]+)\/groups$/);
  if (upper === "GET" && groupsMatch) {
    const groups = await getInternalGroups();
    return { status: 200, json: { groups } };
  }

  const actionMatch = path.match(/^\/api\/sessions\/([^/]+)\/(start|stop|restart|logout)$/);
  if (upper === "POST" && actionMatch) {
    const action = actionMatch[2];
    if (action === "stop") {
      await stopBaileys();
    } else if (action === "logout") {
      await logoutBaileys();
    } else {
      await ensureBaileysStarted();
    }
    return { status: 200, json: { session: getInternalSession() } };
  }

  if (upper === "DELETE" && /^\/api\/sessions\/[^/]+$/.test(path)) {
    await stopBaileys();
    return { status: 200, json: { ok: true } };
  }

  void body;
  return { status: 404, json: { error: `Rute bridge internal tidak dikenal: ${path}` } };
}
