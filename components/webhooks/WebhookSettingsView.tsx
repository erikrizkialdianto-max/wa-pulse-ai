"use client";

import { useEffect, useState } from "react";
import { Copy, KeyRound, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { apiFetch, type SessionPublic } from "@/types/whatsapp";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";

interface SettingsShape {
  globalWebhookUrl: string | null;
  webhookSecret: string;
  webhookEvents: string[];
  hasApiKey: boolean;
}

const EVENT_OPTIONS = [
  { value: "message", label: "message — pesan masuk" },
  { value: "message.ack", label: "message.ack — status baca/terkirim" },
  { value: "group.update", label: "group.update — perubahan grup" },
  { value: "connection.update", label: "connection.update — status sesi" },
];

export function WebhookSettingsView() {
  const [settings, setSettings] = useState<SettingsShape | null>(null);
  const [sessions, setSessions] = useState<SessionPublic[]>([]);
  const [url, setUrl] = useState("");
  const [secret, setSecret] = useState("");
  const [events, setEvents] = useState<string[]>(["message"]);
  const [saving, setSaving] = useState(false);
  const [plainKey, setPlainKey] = useState<string | null>(null);
  const [regenBusy, setRegenBusy] = useState(false);
  const [sessionDrafts, setSessionDrafts] = useState<Record<string, { url: string; groupOnly: boolean }>>({});

  const load = async () => {
    try {
      const [s, sess] = await Promise.all([
        apiFetch<{ settings: SettingsShape }>("/api/settings"),
        apiFetch<{ sessions: SessionPublic[] }>("/api/sessions"),
      ]);
      setSettings(s.settings);
      setUrl(s.settings.globalWebhookUrl ?? "");
      setEvents(s.settings.webhookEvents?.length ? s.settings.webhookEvents : ["message"]);
      setSessions(sess.sessions);
      const drafts: Record<string, { url: string; groupOnly: boolean }> = {};
      for (const item of sess.sessions) {
        drafts[item.id] = {
          url: item.webhookUrl ?? "",
          groupOnly: (item.webhookEvents ?? []).includes("group.only"),
        };
      }
      setSessionDrafts(drafts);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal memuat pengaturan");
    }
  };

  useEffect(() => { load(); }, []);

  const saveGlobal = async () => {
    setSaving(true);
    try {
      await apiFetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          globalWebhookUrl: url.trim() || null,
          ...(secret.trim() ? { webhookSecret: secret.trim() } : {}),
          webhookEvents: events,
        }),
      });
      toast.success("Webhook global disimpan");
      setSecret("");
      load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal menyimpan");
    } finally {
      setSaving(false);
    }
  };

  const saveSessionWebhook = async (session: SessionPublic) => {
    const draft = sessionDrafts[session.id];
    if (!draft) return;
    try {
      await apiFetch(`/api/sessions/${session.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          webhookUrl: draft.url.trim() || null,
          webhookEvents: [
            ...(draft.groupOnly ? [] : ["message"]),
            ...(draft.groupOnly ? ["message", "group.only"] : []),
          ],
        }),
      });
      toast.success(`Webhook sesi ${session.name} disimpan`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal menyimpan webhook sesi");
    }
  };

  const regenerate = async () => {
    if (!confirm("Buat API key baru? Key lama langsung tidak berlaku untuk semua klien.")) return;
    setRegenBusy(true);
    try {
      const data = await apiFetch<{ apiKey: string }>("/api/settings/regenerate-api-key", { method: "POST" });
      setPlainKey(data.apiKey);
      toast.success("API key baru dibuat — salin sekarang, hanya tampil sekali");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal membuat API key");
    } finally {
      setRegenBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-extrabold uppercase tracking-wide">Webhooks &amp; API</h1>
        <p className="mt-1 text-sm text-muted-foreground">Webhook global dan per sesi, plus kunci API untuk REST &amp; webhook di WA-Pulse AI.</p>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Global Webhook Fallback</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="global-wh-url">URL webhook default</Label>
              <Input id="global-wh-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://servermu/webhook-wa" className="font-mono tabular-nums" />
              <p className="text-xs text-muted-foreground">Dipakai bila sesi tidak memiliki webhook spesifik.</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="global-wh-secret">Webhook secret (HMAC)</Label>
              <Input id="global-wh-secret" type="password" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder={settings?.webhookSecret || "belum diatur"} className="font-mono tabular-nums" />
            </div>
            <div className="space-y-2">
              <Label>Jenis event yang dikirim</Label>
              {EVENT_OPTIONS.map((opt) => (
                <label key={opt.value} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={events.includes(opt.value)}
                    onChange={(e) =>
                      setEvents((prev) => (e.target.checked ? [...prev, opt.value] : prev.filter((v) => v !== opt.value)))
                    }
                    className="size-4 rounded border-input accent-emerald-500"
                  />
                  {opt.label}
                </label>
              ))}
            </div>
            <Button onClick={saveGlobal} disabled={saving}>
              {saving ? <Loader2 className="animate-spin" /> : null} Simpan Webhook Global
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Master X-Api-Key</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Status:{" "}
              <strong className="text-foreground">{settings?.hasApiKey ? "Aktif (tersimpan sebagai hash)" : "Belum dibuat"}</strong>
            </p>
            <p className="text-sm text-muted-foreground">
              Klien eksternal memakai header <code className="font-mono text-xs">X-Api-Key: &lt;kunci&gt;</code> untuk
              memanggil REST API (status, kirim pesan, trigger ringkasan). Rotasi kunci akan langsung
              mematikan kunci lama di semua klien.
            </p>
            <Button variant="outline" onClick={regenerate} disabled={regenBusy}>
              {regenBusy ? <Loader2 className="animate-spin" /> : <RefreshCw />} Regenerate API Key
            </Button>
            {plainKey && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3">
                <p className="text-xs font-semibold text-amber-600 dark:text-amber-400">Salin sekarang — hanya tampil sekali:</p>
                <pre className="mt-1 flex items-center justify-between gap-2 overflow-x-auto font-mono text-xs tabular-nums">
                  <span>{plainKey}</span>
                  <button
                    className="shrink-0 rounded-md border border-input bg-background px-2 py-1 text-xs"
                    onClick={async () => {
                      try { await navigator.clipboard.writeText(plainKey); toast.success("API key disalin"); }
                      catch { toast.error("Clipboard tidak tersedia"); }
                    }}
                  >
                    <Copy className="inline size-3.5" /> Salin
                  </button>
                </pre>
              </div>
            )}
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <KeyRound className="size-3.5" /> Dokumentasi mesin: <a className="text-emerald-500 hover:underline" href="/api/openapi.json">/api/openapi.json</a>
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle>Webhook Per Sesi</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {sessions.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">Belum ada sesi. Buat sesi dulu di halaman Sessions.</p>
          ) : sessions.map((s) => (
            <div key={s.id} className="rounded-lg border p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium">{s.name}</p>
                <span className="font-mono text-xs tabular-nums text-muted-foreground">{s.engine} · {s.status}</span>
              </div>
              <div className="mt-3 flex flex-wrap items-end gap-2">
                <div className="min-w-[260px] flex-1">
                  <Label>URL webhook sesi</Label>
                  <Input
                    value={sessionDrafts[s.id]?.url ?? ""}
                    onChange={(e) => setSessionDrafts((prev) => ({ ...prev, [s.id]: { url: e.target.value, groupOnly: prev[s.id]?.groupOnly ?? false } }))}
                    placeholder="https://servermu/webhook-sesi"
                    className="mt-1 font-mono tabular-nums"
                  />
                </div>
                <label className="flex items-center gap-2 pb-2 text-sm">
                  <input
                    type="checkbox"
                    checked={sessionDrafts[s.id]?.groupOnly ?? false}
                    onChange={(e) => setSessionDrafts((prev) => ({ ...prev, [s.id]: { url: prev[s.id]?.url ?? "", groupOnly: e.target.checked } }))}
                    className="size-4 rounded border-input accent-emerald-500"
                  />
                  Hanya grup (@g.us)
                </label>
                <Button size="sm" onClick={() => saveSessionWebhook(s)}>Simpan</Button>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
