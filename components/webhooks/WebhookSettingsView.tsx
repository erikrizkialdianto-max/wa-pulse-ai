"use client";

import { useCallback, useEffect, useState } from "react";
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
  geminiApiKey?: string;
  hasGeminiKey?: boolean;
  geminiModel?: string;
  aiProvider?: string;
  openRouterApiKey?: string;
  hasOpenRouterKey?: boolean;
  openRouterModel?: string;
  aiBaseUrl?: string;
}

interface AiUsageModel {
  provider: string;
  model: string;
  count: number;
  percent: number;
  status: "ok" | "warning" | "exhausted";
}
interface AiUsageShape {
  dayKey: string;
  limit: number;
  models: AiUsageModel[];
}

interface AiProviderPreset {
  id: string;
  name: string;
  desc: string;
  provider?: "gemini" | "openrouter";
  baseUrl?: string;
  model?: string;
  popular?: boolean;
  unsupported?: boolean;
}

const AI_PROVIDERS: AiProviderPreset[] = [
  { id: "gemini", name: "Google AI (Gemini)", desc: "Gemini API — jalur utama", provider: "gemini", baseUrl: "", popular: true },
  { id: "openrouter", name: "OpenRouter", desc: "Router multi-model — fallback", provider: "openrouter", baseUrl: "https://openrouter.ai/api/v1", model: "openrouter/free", popular: true },
  { id: "openai", name: "OpenAI", desc: "API OpenAI resmi (kompatibel)", provider: "openrouter", baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini", popular: true },
  { id: "deepseek", name: "DeepSeek", desc: "API DeepSeek (kompatibel)", provider: "openrouter", baseUrl: "https://api.deepseek.com", model: "deepseek-chat" },
  { id: "groq", name: "Groq", desc: "API Groq (kompatibel)", provider: "openrouter", baseUrl: "https://api.groq.com/openai/v1", model: "llama-3.3-70b-versatile" },
  { id: "xai", name: "xAI", desc: "API xAI / Grok (kompatibel)", provider: "openrouter", baseUrl: "https://api.x.ai/v1", model: "grok-4-fast-non-reasoning" },
  { id: "mistral", name: "Mistral", desc: "API Mistral AI (kompatibel)", provider: "openrouter", baseUrl: "https://api.mistral.ai/v1", model: "mistral-small-latest" },
  { id: "anthropic", name: "Anthropic Claude", desc: "Belum didukung — format API berbeda", unsupported: true },
  { id: "ollama", name: "Ollama (lokal)", desc: "Belum didukung", unsupported: true },
];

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
  const [geminiKeyInput, setGeminiKeyInput] = useState("");
  const [openRouterKeyInput, setOpenRouterKeyInput] = useState("");
  const [aiProvider, setAiProvider] = useState("gemini");
  const [geminiModel, setGeminiModel] = useState("");
  const [openRouterModel, setOpenRouterModel] = useState("");
  const [savingAi, setSavingAi] = useState(false);
  const [aiUsage, setAiUsage] = useState<AiUsageShape | null>(null);
  const [aiBaseUrl, setAiBaseUrl] = useState("");
  const [selectedProviderId, setSelectedProviderId] = useState("gemini");
  const [showProviderPicker, setShowProviderPicker] = useState(false);
  const [providerSearch, setProviderSearch] = useState("");
  const [sessionDrafts, setSessionDrafts] = useState<Record<string, { url: string; groupOnly: boolean }>>({});

  const load = useCallback(async () => {
    try {
      const [s, sess] = await Promise.all([
        apiFetch<{ settings: SettingsShape }>("/api/settings"),
        apiFetch<{ sessions: SessionPublic[] }>("/api/sessions"),
      ]);
      setSettings(s.settings);
      setAiProvider(s.settings.aiProvider ?? "gemini");
      setAiBaseUrl(s.settings.aiBaseUrl ?? "");
      const derivedPreset =
        (s.settings.aiProvider ?? "gemini") === "gemini"
          ? AI_PROVIDERS.find((pr) => pr.id === "gemini")
          : AI_PROVIDERS.find((pr) => pr.provider === "openrouter" && pr.baseUrl === (s.settings.aiBaseUrl ?? "")) ??
            AI_PROVIDERS.find((pr) => pr.id === "openrouter");
      if (derivedPreset) setSelectedProviderId(derivedPreset.id);
      setGeminiModel(s.settings.geminiModel ?? "");
      setOpenRouterModel(s.settings.openRouterModel ?? "");
      try {
        const u = await apiFetch<AiUsageShape>("/api/settings/ai-usage");
        setAiUsage(u);
      } catch {
        setAiUsage(null);
      }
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
  }, []);

  useEffect(() => {
    let alive = true;
    Promise.all([
      apiFetch<{ settings: SettingsShape }>("/api/settings"),
      apiFetch<{ sessions: SessionPublic[] }>("/api/sessions"),
    ])
      .then(async ([s, sess]) => {
        if (!alive) return;
        setSettings(s.settings);
        setAiProvider(s.settings.aiProvider ?? "gemini");
        setAiBaseUrl(s.settings.aiBaseUrl ?? "");
        const derivedPreset =
          (s.settings.aiProvider ?? "gemini") === "gemini"
            ? AI_PROVIDERS.find((pr) => pr.id === "gemini")
            : AI_PROVIDERS.find((pr) => pr.provider === "openrouter" && pr.baseUrl === (s.settings.aiBaseUrl ?? "")) ??
              AI_PROVIDERS.find((pr) => pr.id === "openrouter");
        if (derivedPreset) setSelectedProviderId(derivedPreset.id);
        setGeminiModel(s.settings.geminiModel ?? "");
        setOpenRouterModel(s.settings.openRouterModel ?? "");
        try {
          const u = await apiFetch<AiUsageShape>("/api/settings/ai-usage");
          if (alive) setAiUsage(u);
        } catch {
          if (alive) setAiUsage(null);
        }
        if (!alive) return;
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
      })
      .catch((e) => {
        if (alive) toast.error(e instanceof Error ? e.message : "Gagal memuat pengaturan");
      });
    return () => {
      alive = false;
    };
  }, []);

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

  const saveAiKeys = async () => {
    setSavingAi(true);
    try {
      await apiFetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          aiProvider,
          aiBaseUrl: aiBaseUrl || null,
          geminiModel: geminiModel.trim() || undefined,
          openRouterModel: openRouterModel.trim() || undefined,
          ...(geminiKeyInput.trim() ? { geminiApiKey: geminiKeyInput.trim() } : {}),
          ...(openRouterKeyInput.trim() ? { openRouterApiKey: openRouterKeyInput.trim() } : {}),
        }),
      });
      toast.success("AI API key disimpan (terenkripsi)");
      setGeminiKeyInput("");
      setOpenRouterKeyInput("");
      load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal menyimpan AI API key");
    } finally {
      setSavingAi(false);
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
        <CardHeader><CardTitle>AI API Key Agent &amp; Kuota</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          {aiUsage && aiUsage.models.length > 0 ? (
            <div className="space-y-2">
              {aiUsage.models.map((m) => (
                <div
                  key={`${m.provider}-${m.model}`}
                  className={`rounded-lg border p-3 text-sm ${
                    m.status === "exhausted"
                      ? "border-red-500/50 bg-red-500/10 text-red-600 dark:text-red-400"
                      : m.status === "warning"
                        ? "border-amber-500/50 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                        : "border-input bg-muted/40"
                  }`}
                >
                  <p className="font-medium">
                    Kuota {m.provider} ({m.model}) hari ini (Pacific): {m.count}/{aiUsage.limit} ({m.percent}%)
                  </p>
                  <div className="mt-2 h-2 overflow-hidden rounded bg-background/60">
                    <div
                      className={`h-full ${m.status === "exhausted" ? "bg-red-500" : m.status === "warning" ? "bg-amber-500" : "bg-emerald-500"}`}
                      style={{ width: `${Math.min(100, m.percent)}%` }}
                    />
                  </div>
                  <p className="mt-1.5 text-xs">
                    {m.status === "exhausted"
                      ? "Kuota hari ini HABIS — ganti API key di bawah atau tunggu reset tengah malam Pacific. Sistem otomatis fallback ke OpenRouter."
                      : m.status === "warning"
                        ? "Kuota mendekati batas — siapkan API key cadangan bila panggilan AI mulai gagal."
                        : "Kuota aman untuk hari ini."}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              Belum ada pencatatan pemakaian AI hari ini (Pacific). Panggilan berikutnya akan mulai tercatat di sini.
            </p>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="ai-gemini-key">Gemini API Key</Label>
            <Input
              id="ai-gemini-key"
              type="password"
              value={geminiKeyInput}
              onChange={(e) => setGeminiKeyInput(e.target.value)}
              placeholder={settings?.hasGeminiKey ? `Tersimpan (${settings.geminiApiKey ?? ""}) — isi untuk mengganti` : "Tempel API key Gemini baru di sini"}
              className="font-mono tabular-nums"
              autoComplete="off"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ai-openrouter-key">OpenRouter API Key (fallback)</Label>
            <Input
              id="ai-openrouter-key"
              type="password"
              value={openRouterKeyInput}
              onChange={(e) => setOpenRouterKeyInput(e.target.value)}
              placeholder={settings?.hasOpenRouterKey ? `Tersimpan (${settings.openRouterApiKey ?? ""}) — isi untuk mengganti` : "Tempel API key OpenRouter di sini"}
              className="font-mono tabular-nums"
              autoComplete="off"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label>Provider AI</Label>
              <button
                type="button"
                onClick={() => setShowProviderPicker((v) => !v)}
                className="flex h-9 w-full items-center justify-between rounded-md border border-input bg-background px-3 text-sm"
              >
                <span>{AI_PROVIDERS.find((pr) => pr.id === selectedProviderId)?.name ?? "Pilih provider"}</span>
                <span className="text-xs text-muted-foreground">Default ▾</span>
              </button>
              {showProviderPicker && (
                <div className="space-y-2 rounded-lg border border-input bg-muted/40 p-2">
                  <Input
                    value={providerSearch}
                    onChange={(e) => setProviderSearch(e.target.value)}
                    placeholder="Search"
                    autoFocus
                  />
                  {(() => {
                    const q = providerSearch.trim().toLowerCase();
                    const filtered = AI_PROVIDERS.filter(
                      (pr) => !q || pr.name.toLowerCase().includes(q) || pr.desc.toLowerCase().includes(q),
                    );
                    const renderRow = (pr: AiProviderPreset) => (
                      <button
                        key={pr.id}
                        type="button"
                        disabled={pr.unsupported}
                        onClick={() => {
                          if (!pr.provider) return;
                          setAiProvider(pr.provider);
                          setAiBaseUrl(pr.baseUrl ?? "");
                          if (pr.model) {
                            if (pr.provider === "gemini") setGeminiModel(pr.model);
                            else setOpenRouterModel(pr.model);
                          }
                          setSelectedProviderId(pr.id);
                          setShowProviderPicker(false);
                        }}
                        className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-sm ${
                          pr.unsupported
                            ? "cursor-not-allowed text-muted-foreground/60"
                            : "hover:bg-background"
                        } ${selectedProviderId === pr.id ? "bg-background font-medium" : ""}`}
                      >
                        <span>
                          {selectedProviderId === pr.id ? "✓ " : ""}{pr.name}
                          <span className="block text-xs font-normal text-muted-foreground">{pr.desc}</span>
                        </span>
                        {selectedProviderId === pr.id && <span className="text-xs text-muted-foreground">Default</span>}
                      </button>
                    );
                    const popular = filtered.filter((pr) => pr.popular);
                    const rest = filtered.filter((pr) => !pr.popular);
                    return (
                      <>
                        {popular.length > 0 && (
                          <>
                            <p className="px-1 text-xs font-semibold text-muted-foreground">Popular</p>
                            {popular.map(renderRow)}
                          </>
                        )}
                        {rest.map(renderRow)}
                        {filtered.length === 0 && (
                          <p className="px-1 py-2 text-xs text-muted-foreground">Tidak ada provider yang cocok.</p>
                        )}
                      </>
                    );
                  })()}
                </div>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ai-gemini-model">Model Gemini</Label>
              <Input id="ai-gemini-model" value={geminiModel} onChange={(e) => setGeminiModel(e.target.value)} className="font-mono tabular-nums" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ai-openrouter-model">Model OpenRouter</Label>
              <Input id="ai-openrouter-model" value={openRouterModel} onChange={(e) => setOpenRouterModel(e.target.value)} className="font-mono tabular-nums" />
            </div>
          </div>
          <Button onClick={saveAiKeys} disabled={savingAi}>
            {savingAi ? <Loader2 className="animate-spin" /> : null} Simpan AI API Key
          </Button>
          <p className="text-xs text-muted-foreground">
            Key terenkripsi di database dan tidak pernah ditampilkan utuh. Meteran kuota adalah hitungan lokal atas panggilan yang dibuat aplikasi ini (batas reset tengah malam Pacific).
          </p>
        </CardContent>
      </Card>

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
