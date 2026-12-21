const BRIDGE_URL = () => (process.env.WA_BRIDGE_URL || "").replace(/\/$/, "");

export function bridgeConfigured() {
  return Boolean(BRIDGE_URL());
}

export async function bridgeRequest(method: string, path: string, body?: unknown): Promise<{ status: number; json: any }> {
  const base = BRIDGE_URL();
  if (!base) throw new Error("WA_BRIDGE_URL belum diatur.");
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(process.env.WA_BRIDGE_TOKEN ? { "X-Bridge-Token": process.env.WA_BRIDGE_TOKEN } : {}),
      ...(process.env.WA_BRIDGE_API_KEY ? { "X-Api-Key": process.env.WA_BRIDGE_API_KEY } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}
