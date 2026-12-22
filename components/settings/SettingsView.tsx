"use client";

import { useEffect, useState } from "react";
import { Copy, Eye, EyeOff, KeyRound, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/types/whatsapp";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

type TabId = "engine" | "ai" | "storage" | "notifications";

interface SettingsShape {
  geminiApiKey: string;
  hasGeminiKey: boolean;
  geminiModel: string;
  aiProvider: string;
  openRouterApiKey: string;
  hasOpenRouterKey: boolean;
  openRouterModel: string;
  enableVision: boolean;
  r2AccountId: string | null;
  r2AccessKey: string | null;
  r2SecretKey: string;
  hasR2Secret: boolean;
  r2BucketName: string | null;
  r2PublicUrl: string | null;
  mediaRetentionDays: number;
  messageRetentionDays: number;
  defaultSystemPrompt: string;
  delayMinMs: number;
  delayMaxMs: number;
  maxMessagesPerHour: number;
  autoReadMessages: boolean;
  autoRejectCalls: boolean;
  authStateBackend: string;
  hasApiKey: boolean;
  globalWebhookUrl: string | null;
  webhookSecret: string;
  webhookEvents: string[];
  summaryRecipient: string | null;
  summaryFormat: string;
  fonnteTokenConfigured: boolean;
}

const TABS: Array<{ id: TabId; label: string }> = [
  { id: "engine", label: "Engine & Keamanan" },
  { id: "ai", label: "AI Summarizer" },
  { id: "storage", label: "Media Storage (R2)" },
  { id: "notifications", label: "Webhook & Notifikasi" },
];

export function SettingsView() {
  const [tab, setTab] = useState<TabId>("engine");
  const [settings, setSettings] = useState<SettingsShape | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState<"gemini" | "r2" | null>(null);
  const [plainKey, setPlainKey] = useState<string | null>(null);
  const [showGemini, setShowGemini] = useState(false);

  // Draft per tab
  const [dDelayMin, setDDelayMin] = useState(1500);
  const [dDelayMax, setDDelayMax] = useState(3500);
  const [dMaxPerHour, setDMaxPerHour] = useState(200);
  const [dAutoRead, setDAutoRead] = useState(false);
  const [dAutoReject, setDAutoReject] = useState(true);
  const [dAuthBackend, setDAuthBackend] = useState("folder");

  const [dGeminiKey, setDGeminiKey] = useState("");
  const [dGeminiModel, setDGeminiModel] = useState("gemini-3.5-flash-lite");
  const [dAiProvider, setDAiProvider] = useState("openrouter");
  const [dOrKey, setDOrKey] = useState("");
  const [dOrModel, setDOrModel] = useState("openrouter/free");
  const [dEnableVision, setDE] = useState(true);
  const [dEnableVisionState, setDEState] = useState(true);
  const [dPrompt, setDPrompt] = useState("");

  const [dR2Account, setDR2Account] = useState("");
  const [dR2Access, setDR2Access] = useState("");
  const [dR2Secret, setDR2Secret] = useState("");
  const [dR2Bucket, setDR2Bucket] = useState("");
  const [dR2Public, setDR2Public] = useState("");
  const [dRetention, setDRetention] = useState(7);
  const [dMessageRetention, setDMessageRetention] = useState(30);

  const [dGlobalWebhook, setDGlobalWebhook] = useState("");
  const [dWebhookSecret, setDWebhookSecret] = useState("");
  const [dSummaryRecipient, setDSummaryRecipient] = useState("");
  const [dSummaryFormat, setDSummaryFormat] = useState("text-link");

  const load = async () => {
    try {
      const data = await apiFetch<{ settings: SettingsShape }>("/api/settings");
      const s = data.settings;
      setSettings(s);
      setDDelayMin(s.delayMinMs); setDDelayMax(s.delayMaxMs);
      setDMaxPerHour(s.maxMessagesPerHour);
      setDAutoRead(s.autoReadMessages); setDAutoReject(s.autoRejectCalls);
      setDAuthBackend(s.authStateBackend);
      setDGeminiModel(s.geminiModel);
      setDAiProvider(s.aiProvider || "openrouter");
      setDOrModel(s.openRouterModel || "openrouter/free");
      setDE(s.enableVision);
      setDPrompt(s.defaultSystemPrompt);
      setDR2Account(s.r2AccountId ?? ""); setDR2Access(s.r2AccessKey ?? "");
      setDR2Bucket(s.r2BucketName ?? ""); setDR2Public(s.r2PublicUrl ?? "");
      setDRetention(s.mediaRetentionDays);
      setDMessageRetention(s.messageRetentionDays);
      setDGlobalWebhook(s.globalWebhookUrl ?? "");
      setDSummaryRecipient(s.summaryRecipient ?? "");
      setDSummaryFormat(s.summaryFormat);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal memuat pengaturan");
    }
  };

  useEffect(() => { load(); }, []);

  const put = async (partial: Record<string, unknown>, okMsg = "Pengaturan disimpan") => {
    setSaving(true);
    try {
      await apiFetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(partial),
      });
      toast.success(okMsg);
      await load();
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal menyimpan");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const testGemini = async () => {
    setTesting("gemini");
    try {
      const data = await apiFetch<{ reply: string }>("/api/settings/test-gemini", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          dAiProvider === "openrouter"
            ? { provider: "openrouter", apiKey: dOrKey.trim() || undefined, model: dOrModel }
            : { provider: "gemini", apiKey: dGeminiKey.trim() || undefined, model: dGeminiModel },
        ),
      });
      toast.success(`Gemini terhubung: "${data.reply}"`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Tes Gemini gagal");
    } finally {
      setTesting(null);
    }
  };

  const testR2 = async () => {
    setTesting("r2");
    try {
      const data = await apiFetch<{ key: string }>("/api/settings/test-r2", { method: "POST" });
      toast.success(`Upload tes R2 berhasil: ${data.key}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Tes R2 gagal");
    } finally {
      setTesting(null);
    }
  };

  const regenerateKey = async () => {
    if (!confirm("Buat API key baru? Key lama langsung tidak berlaku.")) return;
    try {
      const data = await apiFetch<{ apiKey: string }>("/api/settings/regenerate-api-key", { method: "POST" });
      setPlainKey(data.apiKey);
      toast.success("API key baru dibuat — salin sekarang");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal membuat API key");
    }
  };

  if (!settings) {
    return <div className="h-64 animate-pulse rounded-xl border bg-card" />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-extrabold uppercase tracking-wide">Settings</h1>
        <p className="mt-1 text-sm text-muted-foreground">Konfigurasi tersimpan langsung ke database dan berlaku untuk seluruh sistem.</p>
      </div>

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Tab pengaturan">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              "rounded-full border px-4 py-2 text-sm font-medium transition-colors",
              tab === t.id
                ? "border-emerald-500 bg-emerald-500 text-emerald-950"
                : "border-border bg-background text-muted-foreground hover:bg-accent",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "engine" && (
        <Card>
          <CardHeader><CardTitle>Tab A — Engine &amp; Keamanan WhatsApp</CardTitle></CardHeader>
          <CardContent className="space-y-6">
            <section className="space-y-3">
              <h4 className="text-sm font-semibold">Global API Key</h4>
              <p className="text-sm text-muted-foreground">
                Status: <strong className="text-foreground">{settings.hasApiKey ? "Aktif (hash tersimpan)" : "Belum dibuat"}</strong>
              </p>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={regenerateKey}><KeyRound /> Generate / Rotasi X-Api-Key</Button>
                {plainKey && (
                  <Button
                    variant="secondary"
                    onClick={async () => { try { await navigator.clipboard.writeText(plainKey); toast.success("API key disalin"); } catch { toast.error("Clipboard tidak tersedia"); } }}
                  >
                    <Copy /> Salin key baru
                  </Button>
                )}
              </div>
              {plainKey && (
                <pre className="overflow-x-auto rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 font-mono text-xs tabular-nums">{plainKey}</pre>
              )}
            </section>

            <section className="space-y-3 border-t pt-5">
              <h4 className="text-sm font-semibold">Anti-Ban &amp; Rate Limiting</h4>
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="delay-min">Delay min (ms)</Label>
                  <Input id="delay-min" type="number" min={0} value={dDelayMin} onChange={(e) => setDDelayMin(Number(e.target.value))} className="font-mono tabular-nums" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="delay-max">Delay max (ms)</Label>
                  <Input id="delay-max" type="number" min={0} value={dDelayMax} onChange={(e) => setDDelayMax(Number(e.target.value))} className="font-mono tabular-nums" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="max-hour">Maks. pesan / jam</Label>
                  <Input id="max-hour" type="number" min={1} value={dMaxPerHour} onChange={(e) => setDMaxPerHour(Number(e.target.value))} className="font-mono tabular-nums" />
                </div>
              </div>
              <div className="flex flex-wrap gap-6">
                <label className="flex items-center gap-2 text-sm">
                  <Switch checked={dAutoRead} onCheckedChange={setDAutoRead} /> Auto-Read Messages
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <Switch checked={dAutoReject} onCheckedChange={setDAutoReject} /> Auto-Reject Incoming Calls
                </label>
              </div>
            </section>

            <section className="space-y-3 border-t pt-5">
              <h4 className="text-sm font-semibold">Session Persistence</h4>
              <div className="max-w-sm space-y-1.5">
                <Label htmlFor="auth-backend">Penyimpanan kredensial Baileys</Label>
                <select
                  id="auth-backend"
                  value={dAuthBackend}
                  onChange={(e) => setDAuthBackend(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="folder">Local File Volume (folder per sesi)</option>
                  <option value="database" disabled>Database / Redis — segera (roadmap)</option>
                </select>
                <p className="text-xs text-muted-foreground">Mode folder aktif sekarang: kredensial terisolasi per sesi di volume server.</p>
              </div>
              <Button
                className="mt-2"
                disabled={saving}
                onClick={() => put({ delayMinMs: dDelayMin, delayMaxMs: dDelayMax, maxMessagesPerHour: dMaxPerHour, autoReadMessages: dAutoRead, autoRejectCalls: dAutoReject, authStateBackend: dAuthBackend })}
              >
                {saving ? <Loader2 className="animate-spin" /> : null} Simpan Pengaturan Engine
              </Button>
            </section>
          </CardContent>
        </Card>
      )}

      {tab === "ai" && (
        <Card>
          <CardHeader><CardTitle>Tab B — AI Summarizer (Gemini)</CardTitle></CardHeader>
          <CardContent className="space-y-5">
            <div className="space-y-1.5">
              <Label htmlFor="ai-provider">Provider AI</Label>
              <select
                id="ai-provider"
                value={dAiProvider}
                onChange={(e) => setDAiProvider(e.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="openrouter">OpenRouter (disarankan — model gratis/router)</option>
                <option value="gemini">Google Gemini</option>
              </select>
              <p className="text-xs text-muted-foreground">OpenRouter dipakai untuk rangkuman teks dan analisis gambar; Gemini tetap tersedia untuk audio/video.</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="gemini-key">GEMINI_API_KEY</Label>
              <div className="flex gap-2">
                <Input
                  id="gemini-key"
                  type={showGemini ? "text" : "password"}
                  value={dGeminiKey}
                  onChange={(e) => setDGeminiKey(e.target.value)}
                  placeholder={settings.hasGeminiKey ? `Tersimpan (${settings.geminiApiKey}) — isi untuk mengganti` : "Tempel kunci Gemini baru…"}
                  className="font-mono tabular-nums"
                  autoComplete="off"
                />
                <Button type="button" variant="outline" size="icon" onClick={() => setShowGemini((v) => !v)} aria-label="Tampilkan/sembunyikan kunci">
                  {showGemini ? <EyeOff /> : <Eye />}
                </Button>
                <Button type="button" variant="secondary" onClick={testGemini} disabled={testing === "gemini"}>
                  {testing === "gemini" ? <Loader2 className="animate-spin" /> : null} Test Connection
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">Kunci tersimpan terenkripsi di database; yang dikirim ke halaman ini selalu versi termask.</p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="gemini-model">Model</Label>
                <select
                  id="gemini-model"
                  value={dGeminiModel}
                  onChange={(e) => setDGeminiModel(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 font-mono text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite (cepat, hemat)</option>
                  <option value="gemini-3.8-flash">gemini-3.8-flash (analisis kompleks)</option>
                  <option value="gemini-2.5-flash">gemini-2.5-flash (legacy — bisa saja tidak tersedia untuk akun baru)</option>
                </select>
              </div>
              <label className="flex items-end gap-2 pb-2 text-sm">
                <Switch checked={dEnableVision} onCheckedChange={setDE} /> Enable Vision AI
                <span className="text-xs text-muted-foreground">(analisis foto/video/audio yang masuk)</span>
              </label>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="or-key">OPENROUTER_API_KEY</Label>
                <Input id="or-key" type="password" value={dOrKey} onChange={(e) => setDOrKey(e.target.value)} placeholder={settings.hasOpenRouterKey ? `Tersimpan (${settings.openRouterApiKey}) — isi untuk mengganti` : "sk-or-…"} className="font-mono tabular-nums" autoComplete="off" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="or-model">Model OpenRouter</Label>
                <Input id="or-model" value={dOrModel} onChange={(e) => setDOrModel(e.target.value)} placeholder="openrouter/free" className="font-mono tabular-nums" list="or-models" />
                <datalist id="or-models">
                  <option value="openrouter/free" />
                  <option value="google/gemini-2.0-flash-001" />
                  <option value="nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free" />
                  <option value="meta-llama/llama-3.3-70b-instruct:free" />
                </datalist>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="master-prompt">Master System Prompt</Label>
              <textarea
                id="master-prompt"
                value={dPrompt}
                onChange={(e) => setDPrompt(e.target.value)}
                rows={6}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <p className="text-xs text-muted-foreground">Dipakai sebagai prompt baku rangkuman; prompt per grup (tab AI Summarizer) menimpanya bila diisi.</p>
            </div>

            <Button
              disabled={saving}
              onClick={() =>
                put({
                  ...(dGeminiKey.trim() ? { geminiApiKey: dGeminiKey.trim() } : {}),
                  geminiModel: dGeminiModel,
                  aiProvider: dAiProvider,
                  openRouterModel: dOrModel,
                  ...(dOrKey.trim() ? { openRouterApiKey: dOrKey.trim() } : {}),
                  enableVision: dEnableVision,
                  defaultSystemPrompt: dPrompt,
                })
              }
            >
              {saving ? <Loader2 className="animate-spin" /> : null} Simpan Pengaturan AI
            </Button>
          </CardContent>
        </Card>
      )}

      {tab === "storage" && (
        <Card>
          <CardHeader><CardTitle>Tab C — Media Storage (Cloudflare R2 / S3)</CardTitle></CardHeader>
          <CardContent className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="r2-account">Account ID</Label>
                <Input id="r2-account" value={dR2Account} onChange={(e) => setDR2Account(e.target.value)} placeholder="xxxxxxxx" className="font-mono tabular-nums" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="r2-bucket">Bucket Name</Label>
                <Input id="r2-bucket" value={dR2Bucket} onChange={(e) => setDR2Bucket(e.target.value)} placeholder="wa-pulse-media" className="font-mono tabular-nums" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="r2-access">Access Key ID</Label>
                <Input id="r2-access" value={dR2Access} onChange={(e) => setDR2Access(e.target.value)} className="font-mono tabular-nums" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="r2-secret">Secret Access Key</Label>
                <Input id="r2-secret" type="password" value={dR2Secret} onChange={(e) => setDR2Secret(e.target.value)} placeholder={settings.hasR2Secret ? `Tersimpan (${settings.r2SecretKey}) — isi untuk mengganti` : ""} className="font-mono tabular-nums" autoComplete="off" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="r2-public">Custom Public Domain</Label>
                <Input id="r2-public" value={dR2Public} onChange={(e) => setDR2Public(e.target.value)} placeholder="https://media.domainmuLetak" className="font-mono tabular-nums" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="r2-retention">Retensi media (hari)</Label>
                <Input id="r2-retention" type="number" min={1} value={dRetention} onChange={(e) => setDRetention(Number(e.target.value))} className="font-mono tabular-nums" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="msg-retention">Retensi log pesan (hari)</Label>
                <Input id="msg-retention" type="number" min={0} value={dMessageRetention} onChange={(e) => setDMessageRetention(Number(e.target.value))} className="font-mono tabular-nums" />
                <p className="text-[11px] text-muted-foreground">0 = tidak pernah dibersihkan. Hanya pesan mentah yang sudah dirangkum yang dihapus cron; hasil rangkuman tetap disimpan.</p>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              Bila R2 belum lengkap, media disimpan lokal di server dan disajikan lewat `/api/media/...` — URL yang tersimpan di log pesan tetap bekerja di kedua mode.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={testR2} disabled={testing === "r2"}>
                {testing === "r2" ? <Loader2 className="animate-spin" /> : null} Test Upload
              </Button>
              <Button
                disabled={saving}
                onClick={() =>
                  put({
                    r2AccountId: dR2Account.trim() || null,
                    r2AccessKey: dR2Access.trim() || null,
                    ...(dR2Secret.trim() ? { r2SecretKey: dR2Secret.trim() } : {}),
                    r2BucketName: dR2Bucket.trim() || null,
                    r2PublicUrl: dR2Public.trim() || null,
                    mediaRetentionDays: dRetention,
                    messageRetentionDays: dMessageRetention,
                  })
                }
              >
                {saving ? <Loader2 className="animate-spin" /> : null} Simpan Pengaturan Storage
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {tab === "notifications" && (
        <Card>
          <CardHeader><CardTitle>Tab D — Webhook &amp; Notifikasi Pengiriman</CardTitle></CardHeader>
          <CardContent className="space-y-5">
            <div className="space-y-1.5">
              <Label htmlFor="global-wh">Global Webhook Fallback URL</Label>
              <Input id="global-wh" value={dGlobalWebhook} onChange={(e) => setDGlobalWebhook(e.target.value)} placeholder="https://servermu/webhook-global" className="font-mono tabular-nums" />
              <p className="text-xs text-muted-foreground">Dipakai bila sesi tidak memiliki webhook spesifik. Payload keluar ditandatangani HMAC-SHA256 dengan secret di bawah.</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="wh-secret">Webhook Secret (HMAC-SHA256)</Label>
              <Input id="wh-secret" type="password" value={dWebhookSecret} onChange={(e) => setDWebhookSecret(e.target.value)} placeholder={settings.webhookSecret || "belum diatur"} className="font-mono tabular-nums" autoComplete="off" />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="summary-recipient">Nomor WA admin penerima laporan</Label>
                <Input id="summary-recipient" value={dSummaryRecipient} onChange={(e) => setDSummaryRecipient(e.target.value)} placeholder="628…@s.whatsapp.net" className="font-mono tabular-nums" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="summary-format">Format pengiriman</Label>
                <select
                  id="summary-format"
                  value={dSummaryFormat}
                  onChange={(e) => setDSummaryFormat(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="text-link">Teks ringkas + lampiran bila ada</option>
                  <option value="text">Teks ringkas saja</option>
                  <option value="csv">Teks + CSV terlampir</option>
                </select>
              </div>
            </div>
            <Button
              disabled={saving}
              onClick={() =>
                put({
                  globalWebhookUrl: dGlobalWebhook.trim() || null,
                  ...(dWebhookSecret.trim() ? { webhookSecret: dWebhookSecret.trim() } : {}),
                  summaryRecipient: dSummaryRecipient.trim() || null,
                  summaryFormat: dSummaryFormat,
                })
              }
            >
              {saving ? <Loader2 className="animate-spin" /> : null} Simpan Pengaturan Notifikasi
            </Button>
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <RefreshCw className="size-3.5" /> Rotasi Master X-Api-Key ada di tab Engine &amp; Keamanan.
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

