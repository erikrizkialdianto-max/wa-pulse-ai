"use client";

import { useEffect, useState } from "react";
import { Copy, Download, Loader2, Send, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { apiFetch, type GroupConfig, type SessionPublic, type SummaryReport, type SummaryRow } from "@/types/whatsapp";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

const SCHEDULES = [
  { label: "Harian 17:00", value: "0 17 * * *" },
  { label: "Harian 12:00 & 20:00", value: "0 12,20 * * *" },
  { label: "Tiap 6 jam", value: "0 */6 * * *" },
  { label: "Manual saja", value: "manual" },
];

function cronToTime(cron: string): string {
  const f = cron.trim().split(/\s+/);
  if (f.length !== 5) return "17:00";
  const hh = /^\d+$/.test(f[1]) ? f[1].padStart(2, "0") : "17";
  const mm = /^\d+$/.test(f[0]) ? f[0].padStart(2, "0") : "00";
  return `${hh}:${mm}`;
}

function cronFromTime(time: string): string {
  const [h, m] = time.split(":").map((v) => parseInt(v, 10) || 0);
  return `${m} ${h} * * *`;
}

interface RemoteGroup {
  id: string;
  name: string;
  participants: number;
  configured?: boolean;
  config?: GroupConfig | null;
}

function rowsToCsv(rows: SummaryRow[]): string {
  const esc = (v: string) => `"${String(v).replace(/"/g, '""')}"`;
  const head = ["Waktu", "Penjual/Pengirim", "Keterangan Unit/Item", "Tahun/Spesifikasi", "Harga", "Status Media"];
  const lines = rows.map((r) => [r.waktu, r.penjual, r.item, r.spesifikasi, r.harga, r.media].map(esc).join(","));
  return "\uFEFF" + [head.map(esc).join(","), ...lines].join("\r\n");
}

export function AiSummarizerView() {
  const [groups, setGroups] = useState<GroupConfig[]>([]);
  const [reports, setReports] = useState<SummaryReport[]>([]);
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  const [promptDraft, setPromptDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [sessions, setSessions] = useState<SessionPublic[]>([]);
  const [pickerSessionId, setPickerSessionId] = useState("");
  const [remoteGroups, setRemoteGroups] = useState<RemoteGroup[]>([]);
  const [groupsMsg, setGroupsMsg] = useState("");
  const [loadingGroups, setLoadingGroups] = useState(false);
  const [manualTime, setManualTime] = useState("17:00");
  const [scheduleTimes, setScheduleTimes] = useState<Record<string, string>>({});

  const load = async () => {
    try {
      const [g, r, s] = await Promise.all([
        apiFetch<{ groups: GroupConfig[] }>("/api/groups"),
        apiFetch<{ reports: SummaryReport[] }>("/api/reports"),
        apiFetch<{ sessions: SessionPublic[] }>("/api/sessions").catch(() => ({ sessions: [] as SessionPublic[] })),
      ]);
      setGroups(g.groups);
      setSessions(s.sessions);
      setPickerSessionId((cur) => cur || s.sessions[0]?.id || "");
      setScheduleTimes(Object.fromEntries(g.groups.map((gr) => [gr.id, cronToTime(gr.scheduleCron)])));
      setReports(r.reports);
      setSelectedReportId((cur) => cur ?? r.reports[0]?.id ?? null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal memuat grup");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const selectedGroup = groups.find((g) => g.id === reports.find((r) => r.id === selectedReportId)?.groupId) ?? groups[0];
  const selectedReport = reports.find((r) => r.id === selectedReportId) ?? reports[0];

  useEffect(() => {
    if (selectedGroup) setPromptDraft(selectedGroup.customPrompt ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedGroup?.id]);

  const patchGroup = async (id: string, patch: Record<string, unknown>, optimistic?: GroupConfig) => {
    if (optimistic) setGroups((prev) => prev.map((g) => (g.id === id ? optimistic : g)));
    try {
      await apiFetch(`/api/groups/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal menyimpan grup");
      load();
    }
  };

  const loadRemoteGroups = async (sessionId = pickerSessionId) => {
    if (!sessionId) return;
    setLoadingGroups(true);
    try {
      const data = await apiFetch<{ groups: RemoteGroup[]; error?: string }>(`/api/sessions/${sessionId}/groups`);
      setRemoteGroups(data.groups);
      setGroupsMsg(
        data.groups.length
          ? `${data.groups.length} grup ditemukan dari sesi terpilih.`
          : "Tidak ada grup. Pastikan sesi terhubung (scan QR di halaman Sessions) lalu muat ulang.",
      );
    } catch (e) {
      setRemoteGroups([]);
      setGroupsMsg(e instanceof Error ? e.message : "Gagal memuat grup sesi.");
    } finally {
      setLoadingGroups(false);
    }
  };

  const activateGroup = async (rg: RemoteGroup) => {
    if (!pickerSessionId) return;
    try {
      await apiFetch("/api/groups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: pickerSessionId,
          groupJid: rg.id,
          groupName: rg.name,
          isAutoSummarize: false,
          scheduleCron: cronFromTime(manualTime),
        }),
      });
      toast.success(`Grup ${rg.name} kini dipantau — atur jadwalnya di tabel bawah`);
      await load();
      await loadRemoteGroups(pickerSessionId);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal mengaktifkan grup");
    }
  };

  const deactivateGroup = async (rg: RemoteGroup) => {
    if (!rg.config) return;
    try {
      await apiFetch(`/api/groups/${rg.config.id}`, { method: "DELETE" });
      toast.success(`Grup ${rg.name} berhenti dipantau`);
      await load();
      await loadRemoteGroups(pickerSessionId);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal menonaktifkan grup");
    }
  };

  const runNow = async (group: GroupConfig) => {
    setRunningId(group.id);
    try {
      // Prompt yang sedang ditulis di kolom untuk grup ini disimpan dulu,
      // agar AI merangkum spesifik sesuai tulisan tersebut — bukan prompt
      // master bawaan sistem.
      if (selectedGroup?.id === group.id && (promptDraft.trim() || null) !== (group.customPrompt || null)) {
        await patchGroup(group.id, { customPrompt: promptDraft.trim() || null }, { ...group, customPrompt: promptDraft.trim() || null });
      }
      const data = await apiFetch<{ report: SummaryReport; sentToWa: boolean; error?: string }>("/api/summarizer/trigger", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupConfigId: group.id }),
      });
      toast.success(data.sentToWa ? `Rangkuman ${group.groupName} terkirim ke WA` : "Rangkuman tersimpan sebagai analisa — periksa dulu, lalu klik Kirim ke WA");
      setSelectedReportId(data.report.id);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Rangkuman gagal");
    } finally {
      setRunningId(null);
    }
  };

  const resendReport = async () => {
    if (!selectedReport) return;
    setResending(true);
    try {
      const data = await apiFetch<{ destination?: string }>(`/api/reports/${selectedReport.id}/resend`, { method: "POST" });
      toast.success(`Rangkuman dikirim ke ${data.destination || "WA"}`);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal mengirim ulang");
    } finally {
      setResending(false);
    }
  };

  const exportCsv = () => {
    if (!selectedReport) return;
    const blob = new Blob([rowsToCsv(selectedReport.structuredData)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `rangkuman-${selectedReport.periodStart.slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("CSV diunduh");
  };

  const copyMarkdown = async () => {
    if (!selectedReport) return;
    try {
      await navigator.clipboard.writeText(selectedReport.markdownSummary);
      toast.success("Markdown disalin — tempel ke WhatsApp");
    } catch {
      toast.error("Clipboard tidak tersedia di browser ini");
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-9 w-64 animate-pulse rounded bg-muted" />
        <div className="h-64 animate-pulse rounded-xl border bg-card" />
        <div className="h-64 animate-pulse rounded-xl border bg-card" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-extrabold uppercase tracking-wide">AI Summarizer</h1>
        <p className="mt-1 text-sm text-muted-foreground">Pantau grup, atur jadwal rangkum otomatis, dan hasil ekstraksi AI per pesan.</p>
      </div>

      <Card>
        <CardHeader><CardTitle>Pilih Grup yang Akan Dirangkum</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[220px] flex-1 space-y-1.5">
              <Label htmlFor="picker-session">Sesi</Label>
              <select
                id="picker-session"
                value={pickerSessionId}
                onChange={(e) => { setPickerSessionId(e.target.value); setRemoteGroups([]); setGroupsMsg(""); }}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="">— pilih sesi —</option>
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>{s.name} ({s.engine})</option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="manual-time">Jam rangkum manual</Label>
              <Input id="manual-time" type="time" value={manualTime} onChange={(e) => setManualTime(e.target.value)} className="w-36 font-mono tabular-nums" />
            </div>
            <Button variant="outline" onClick={() => loadRemoteGroups()} disabled={!pickerSessionId || loadingGroups}>
              {loadingGroups ? <Loader2 className="animate-spin" /> : null} Muat Grup
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Hanya grup yang diaktifkan di sini yang disimpan pesannya dan dirangkum. Jam manual dipakai sebagai jadwal awal grup baru (bisa diubah per grup di tabel bawah).
          </p>
          {groupsMsg && <p className="text-xs text-muted-foreground">{groupsMsg}</p>}
          {remoteGroups.length > 0 && (
            <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
              {remoteGroups.map((rg) => (
                <div key={rg.id} className="flex flex-wrap items-center gap-3 rounded-lg border p-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{rg.name}</p>
                    <p className="truncate font-mono text-[11px] tabular-nums text-muted-foreground">{rg.id} · {rg.participants} anggota</p>
                  </div>
                  {rg.configured ? (
                    <>
                      <Badge variant="working">Terpantau</Badge>
                      <Button size="sm" variant="outline" onClick={() => deactivateGroup(rg)}>Nonaktifkan</Button>
                    </>
                  ) : (
                    <Button size="sm" onClick={() => activateGroup(rg)}>Aktifkan &amp; Pantau</Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Monitoring Grup</CardTitle></CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className="border-b bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="px-4 py-3 font-semibold">Grup</th>
                  <th className="px-4 py-3 font-semibold">Sesi</th>
                  <th className="px-4 py-3 font-semibold">Auto-Summarize</th>
                  <th className="px-4 py-3 font-semibold">Jadwal</th>
                  <th className="px-4 py-3 font-semibold">Terakhir Dirangkum</th>
                  <th className="px-4 py-3 text-right font-semibold">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {groups.length === 0 ? (
                  <tr><td colSpan={6} className="px-4 py-10 text-center text-muted-foreground">Belum ada grup terpantau. Pilih grup dari halaman Sessions untuk mulai memantau.</td></tr>
                ) : groups.map((g) => (
                  <tr key={g.id} className="border-b last:border-0 hover:bg-accent/50">
                    <td className="px-4 py-3">
                      <p className="font-medium">{g.groupName}</p>
                      <p className="font-mono text-xs tabular-nums text-muted-foreground">{g.groupJid}</p>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{g.session?.name ?? "—"}</td>
                    <td className="px-4 py-3">
                      <Switch
                        checked={g.isAutoSummarize}
                        onCheckedChange={(v) => patchGroup(g.id, { isAutoSummarize: v }, { ...g, isAutoSummarize: v })}
                        aria-label={`Auto-summarize ${g.groupName}`}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={SCHEDULES.some((s) => s.value === g.scheduleCron) ? g.scheduleCron : "manual"}
                          onChange={(e) => {
                            const v = e.target.value;
                            if (v !== "manual") setScheduleTimes((prev) => ({ ...prev, [g.id]: cronToTime(v) }));
                            patchGroup(g.id, { scheduleCron: v }, { ...g, scheduleCron: v });
                          }}
                          className="h-8 rounded-md border border-input bg-background px-2 text-xs shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          aria-label="Jadwal rangkuman"
                        >
                          {SCHEDULES.map((s) => (
                            <option key={s.value} value={s.value}>{s.label}</option>
                          ))}
                        </select>
                        <input
                          type="time"
                          value={scheduleTimes[g.id] ?? cronToTime(g.scheduleCron)}
                          onChange={(e) => {
                            const t = e.target.value;
                            setScheduleTimes((prev) => ({ ...prev, [g.id]: t }));
                            if (t) patchGroup(g.id, { scheduleCron: cronFromTime(t) }, { ...g, scheduleCron: cronFromTime(t) });
                          }}
                          className="h-8 w-[118px] rounded-md border border-input bg-background px-2 font-mono text-xs tabular-nums shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          aria-label={`Jam rangkum manual ${g.groupName}`}
                          title="Set manual: jam rangkum harian grup ini"
                        />
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs tabular-nums text-muted-foreground">
                      {g.lastSummarizedAt ? new Date(g.lastSummarizedAt).toLocaleString("id-ID") : "belum pernah"}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button size="sm" onClick={() => runNow(g)} disabled={runningId === g.id}>
                        {runningId === g.id ? <Loader2 className="animate-spin" /> : <Sparkles />}
                        Summarize Now
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 xl:grid-cols-5">
        <Card className="xl:col-span-3">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle>Hasil Rangkuman AI</CardTitle>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={exportCsv} disabled={!selectedReport}><Download /> Export CSV</Button>
                <Button size="sm" variant="outline" onClick={copyMarkdown} disabled={!selectedReport}><Copy /> Copy Markdown</Button>
                {selectedReport && !selectedReport.sentToWa && (
                  <Button size="sm" onClick={resendReport} disabled={resending}>
                    {resending ? <Loader2 className="animate-spin" /> : <Send />} Kirim ke WA
                  </Button>
                )}
              </div>
            </div>
            {reports.length > 0 && (
              <select
                value={selectedReport?.id ?? ""}
                onChange={(e) => setSelectedReportId(e.target.value)}
                className="mt-2 h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-label="Pilih laporan"
              >
                {reports.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.group?.groupName ?? "Grup"} — {new Date(r.createdAt).toLocaleString("id-ID")} {r.sentToWa ? "(terkirim ke WA)" : ""}
                  </option>
                ))}
              </select>
            )}
          </CardHeader>
          <CardContent className="p-0">
            {!selectedReport ? (
              <p className="px-6 py-12 text-center text-sm text-muted-foreground">Belum ada hasil rangkuman. Tekan <strong>Summarize Now</strong> pada grup untuk membuat yang pertama.</p>
            ) : selectedReport.structuredData.length === 0 ? (
              <div className="px-6 py-5">
                <p className="mb-2 text-xs text-muted-foreground">Tidak ada baris terstruktur (unit/harga) pada laporan ini — berikut isi pesan yang dirangkum apa adanya:</p>
                <pre className="whitespace-pre-wrap rounded-lg border bg-muted/40 p-4 font-mono text-xs leading-relaxed">{selectedReport.markdownSummary}</pre>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-sm">
                  <thead>
                    <tr className="border-b bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
                      <th className="px-4 py-3 font-semibold">Waktu</th>
                      <th className="px-4 py-3 font-semibold">Penjual/Pengirim</th>
                      <th className="px-4 py-3 font-semibold">Keterangan Unit/Item</th>
                      <th className="px-4 py-3 font-semibold">Tahun/Spesifikasi</th>
                      <th className="px-4 py-3 font-semibold">Harga</th>
                      <th className="px-4 py-3 font-semibold">Status Media</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedReport.structuredData.map((row, i) => (
                      <tr key={i} className="border-b last:border-0 hover:bg-accent/50">
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono tabular-nums">{row.waktu}</td>
                        <td className="px-4 py-2.5 font-medium">{row.penjual}</td>
                        <td className="px-4 py-2.5">{row.item}</td>
                        <td className="px-4 py-2.5 text-muted-foreground">{row.spesifikasi}</td>
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono tabular-nums">{row.harga}</td>
                        <td className="px-4 py-2.5">
                          <Badge variant={row.media && row.media !== "-" ? "secondary" : "outline"}>{row.media}</Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader><CardTitle>Custom System Prompt</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <p className="text-xs text-muted-foreground">
              Prompt khusus untuk grup terpilih{selectedGroup ? `: ${selectedGroup.groupName}` : ""}. Kosong berarti memakai prompt master dari Pengaturan.
            </p>
            <textarea
              value={promptDraft}
              onChange={(e) => setPromptDraft(e.target.value)}
              rows={7}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              placeholder="Contoh: Kelompokkan pesan pengirim yang sama dalam 5 menit; abaikan basa-basi…"
            />
            <div className="flex items-center justify-between">
              <Label className="text-xs text-muted-foreground">Penerima laporan (targetRecipient)</Label>
            </div>
            <RecipientEditor key={selectedGroup?.id} group={selectedGroup} onSaved={load} />
            <Button
              className="w-full"
              disabled={!selectedGroup}
              onClick={async () => {
                if (!selectedGroup) return;
                await patchGroup(selectedGroup.id, { customPrompt: promptDraft.trim() || null }, { ...selectedGroup, customPrompt: promptDraft.trim() || null });
                toast.success("Prompt grup disimpan");
              }}
            >
              Simpan Prompt Grup
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function RecipientEditor({ group, onSaved }: { group?: GroupConfig; onSaved: () => Promise<void> }) {
  const [value, setValue] = useState(group?.targetRecipient ?? "");
  useEffect(() => { setValue(group?.targetRecipient ?? ""); }, [group?.id, group?.targetRecipient]);
  if (!group) return <p className="text-sm text-muted-foreground">Pilih grup dulu.</p>;
  return (
    <div className="flex gap-2">
      <Input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="628…@s.whatsapp.net atau grup@g.us"
        className="font-mono tabular-nums"
      />
      <Button
        variant="outline"
        onClick={async () => {
          try {
            await apiFetch(`/api/groups/${group.id}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ targetRecipient: value.trim() || null }),
            });
            toast.success("Tujuan laporan disimpan");
            onSaved();
          } catch (e) {
            toast.error(e instanceof Error ? e.message : "Gagal menyimpan");
          }
        }}
      >
        Simpan
      </Button>
    </div>
  );
}
