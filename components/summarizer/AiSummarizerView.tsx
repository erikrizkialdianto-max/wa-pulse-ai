"use client";

import { useEffect, useMemo, useState } from "react";
import { Copy, Download, Eye, FileText, LayoutGrid, Loader2, Search, Send, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { apiFetch, type GroupConfig, type SessionPublic, type SummaryReport, type SummaryRow, type TabulasiRow } from "@/types/whatsapp";
import { toPlainPhoneInput } from "@/lib/phone";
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

/** Export PDF tabulasi laporan terpilih (per pengirim, siap bagikan). */
async function exportTabulasiPdfClick(report: SummaryReport): Promise<void> {
  const { exportTabulasiPdf } = await import("@/lib/tabulasi-pdf");
  const blob = await exportTabulasiPdf({
    groupName: report.group?.groupName ?? "Grup",
    periodStart: report.periodStart,
    periodEnd: report.periodEnd,
    messageCount: report.messageCount,
    rows: report.tabulasi ?? [],
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `tabulasi-${report.periodStart.slice(0, 10)}.pdf`;
  a.click();
  URL.revokeObjectURL(url);
}

/** Tabulasi: pesan sumber dikelompokkan per pengirim (urutan pertama muncul). */
function tabulasiBySender(rows: TabulasiRow[]): Array<{ label: string; rows: TabulasiRow[] }> {
  const map = new Map<string, { label: string; rows: TabulasiRow[] }>();
  for (const r of rows) {
    const label = r.senderName?.trim() || r.senderNumber || "Anggota grup";
    const key = label.toLowerCase();
    const cur = map.get(key) ?? { label, rows: [] };
    cur.rows.push(r);
    map.set(key, cur);
  }
  return [...map.values()];
}

function rowsToCsv(rows: SummaryRow[]): string {
  const esc = (v: string) => `"${String(v).replace(/"/g, '""')}"`;
  const head = ["Waktu", "Penjual/Pengirim", "Keterangan Unit/Item", "Tahun/Spesifikasi", "Harga", "Status Media"];
  const lines = rows.map((r) => [r.waktu, r.penjualDisplay ?? r.penjual, r.item, r.spesifikasi, r.harga, r.media].map(esc).join(","));
  return "\uFEFF" + [head.map(esc).join(","), ...lines].join("\r\n");
}

export function AiSummarizerView() {
  const [groups, setGroups] = useState<GroupConfig[]>([]);
  const [reports, setReports] = useState<SummaryReport[]>([]);
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  const [showTabulasi, setShowTabulasi] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [promptDraft, setPromptDraft] = useState("");
  const [recipientDraft, setRecipientDraft] = useState("");
  const [selectedGroupId, setSelectedGroupId] = useState<string>("");
  const [sendingPanel, setSendingPanel] = useState(false);
  const [reportQuery, setReportQuery] = useState("");
  const [reportFrom, setReportFrom] = useState("");
  const [reportTo, setReportTo] = useState("");
  const [loading, setLoading] = useState(true);
  const [sessions, setSessions] = useState<SessionPublic[]>([]);
  const [pickerSessionId, setPickerSessionId] = useState("");
  const [remoteGroups, setRemoteGroups] = useState<RemoteGroup[]>([]);
  const [groupQuery, setGroupQuery] = useState("");
  const [groupsMsg, setGroupsMsg] = useState("");
  const [loadingGroups, setLoadingGroups] = useState(false);
  const [manualTime, setManualTime] = useState("17:00");
  const [scheduleTimes, setScheduleTimes] = useState<Record<string, string>>({});

  // Daftar grup pemilih: selalu A–Z menurut nama, terfilter pencarian.
  const visibleRemoteGroups = useMemo(() => {
    const q = groupQuery.trim().toLowerCase();
    return remoteGroups
      .filter((rg) => !q || rg.name.toLowerCase().includes(q) || rg.id.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name, "id", { sensitivity: "base" }));
  }, [remoteGroups, groupQuery]);

  const load = async () => {
    try {
      const [g, r, s] = await Promise.all([
        apiFetch<{ groups: GroupConfig[] }>("/api/groups"),
        apiFetch<{ reports: SummaryReport[] }>("/api/reports"),
        apiFetch<{ sessions: SessionPublic[] }>("/api/sessions").catch(() => ({ sessions: [] as SessionPublic[] })),
      ]);
      setGroups(g.groups);
      setSelectedGroupId((cur) => (cur && g.groups.some((gr) => gr.id === cur) ? cur : g.groups[0]?.id ?? ""));
      setSessions(s.sessions);
      // Default ke sesi yang sedang WORKING (nomor login aktif) —
      // aktivasi grup harus masuk ke sesi itulah, bukan sesi pertama.
      setPickerSessionId((cur) => cur || s.sessions.find((x) => x.status === "WORKING")?.id || s.sessions[0]?.id || "");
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

  const fetchReports = async () => {
    const params = new URLSearchParams();
    if (reportQuery.trim()) params.set("q", reportQuery.trim());
    if (reportFrom) params.set("from", reportFrom);
    if (reportTo) params.set("to", reportTo);
    const qs = params.toString();
    const r = await apiFetch<{ reports: SummaryReport[] }>(`/api/reports${qs ? `?${qs}` : ""}`);
    setReports(r.reports);
  };

  useEffect(() => {
    const t = setTimeout(() => { void fetchReports().catch(() => null); }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reportQuery, reportFrom, reportTo]);

  const selectedGroup = groups.find((g) => g.id === selectedGroupId) ?? groups[0];
  const selectedGroupReports = useMemo(
    () => reports.filter((r) => r.groupId === selectedGroup?.id),
    [reports, selectedGroup?.id],
  );
  const selectedReport = selectedGroupReports.find((r) => r.id === selectedReportId) ?? selectedGroupReports[0];

  useEffect(() => {
    if (selectedGroup) {
      setPromptDraft(selectedGroup.customPrompt ?? "");
      setRecipientDraft(toPlainPhoneInput(selectedGroup.targetRecipient));
    }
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
          isMonitored: true,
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
      // Nonaktifkan saja (konfigurasi & riwayatnya tidak dihapus).
      await apiFetch(`/api/groups/${rg.config.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isMonitored: false }),
      });
      toast.success(`Grup ${rg.name} berhenti dipantau`);
      await load();
      await loadRemoteGroups(pickerSessionId);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal menonaktifkan grup");
    }
  };

  // Sinkron otomatis: setiap sesi terpilih (nomor bot login) memuat daftar
  // grupnya sendiri dari WhatsApp, lalu diperbarui tiap 30 detik — grup yang
  // tampil selalu sesuai nomor yang sedang terhubung di sesi itu.
  useEffect(() => {
    if (!pickerSessionId) return;
    loadRemoteGroups(pickerSessionId);
    const t = setInterval(() => loadRemoteGroups(pickerSessionId), 30000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickerSessionId]);

  const [runStartedAt, setRunStartedAt] = useState<number | null>(null);
  const [runElapsed, setRunElapsed] = useState(0);
  useEffect(() => {
    if (!runningId || !runStartedAt) return;
    const t = setInterval(() => setRunElapsed(Math.floor((Date.now() - runStartedAt) / 1000)), 1000);
    return () => clearInterval(t);
  }, [runningId, runStartedAt]);

  const runNow = async (group: GroupConfig, send = false) => {
    setRunningId(group.id);
    setRunStartedAt(Date.now());
    setRunElapsed(0);
    try {
      // Prompt yang sedang ditulis di kolom untuk grup ini disimpan dulu,
      // agar AI merangkum spesifik sesuai tulisan tersebut — bukan prompt
      // master bawaan sistem.
      if (selectedGroup?.id === group.id && (promptDraft.trim() || null) !== (group.customPrompt || null)) {
        await patchGroup(group.id, { customPrompt: promptDraft.trim() || null }, { ...group, customPrompt: promptDraft.trim() || null });
      }
      const startedAt = Date.now();
      const data = await apiFetch<{ report?: SummaryReport; sentToWa?: boolean; destination?: string; accepted?: boolean; error?: string }>("/api/summarizer/trigger", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupConfigId: group.id, send, async: !send }),
      });
      if (data.accepted) {
        // Berjalan di latar: polling laporan baru sampai muncul (maks ±4 menit).
        toast.info("Rangkuman berjalan di latar — tombol menunjukkan waktu berlalu.");
        for (let attempt = 0; attempt < 48; attempt++) {
          await new Promise((r) => setTimeout(r, 5000));
          const fresh = await apiFetch<{ reports: SummaryReport[] }>("/api/reports").catch(() => null);
          const found = fresh?.reports?.find(
            (r) => r.groupId === group.id && new Date(r.createdAt).getTime() >= startedAt - 5000,
          );
          if (found) {
            toast.success("Rangkuman tersimpan sebagai analisa — periksa dulu, lalu klik Kirim ke WA");
            setSelectedReportId(found.id);
            setSelectedGroupId(group.id);
            await load();
            return;
          }
        }
        toast.warning("Masih berjalan di latar — periksa Hasil Rangkuman beberapa saat lagi.");
        await load();
        return;
      }
      toast.success(data.sentToWa ? `Rangkuman terkirim ke ${data.destination || "WA"}` : "Rangkuman tersimpan sebagai analisa — periksa dulu, lalu klik Kirim ke WA");
      if (data.report) setSelectedReportId(data.report.id);
      setSelectedGroupId(group.id);
      await load();
    } catch (e) {
      const message = e instanceof Error ? e.message : "";
      if (message.includes("Tidak ada pesan baru")) {
        setSelectedGroupId(group.id);
        toast.success("Tidak ada pesan baru — ini laporan terakhir grup ini");
      } else {
        toast.error(message || "Rangkuman gagal");
      }
    } finally {
      setRunningId(null);
      setRunStartedAt(null);
    }
  };

  /** Simpan prompt + nomor penerima dari panel untuk grup terpilih. */
  const savePanel = async (group: GroupConfig) => {
    await patchGroup(group.id, { customPrompt: promptDraft.trim() || null }, { ...group, customPrompt: promptDraft.trim() || null });
    await patchGroup(group.id, { targetRecipient: recipientDraft.trim() || null }, { ...group, targetRecipient: recipientDraft.trim() || null });
  };

  /**
   * Tahap 1 — pastikan data sudah diekstraksi menjadi laporan grup ini.
   * Mengembalikan id laporan (baru dari ekstraksi, atau laporan terakhir
   * bila tidak ada pesan baru), atau null bila grup belum pernah dirangkum.
   */
  const ensureAnalyzedReport = async (group: GroupConfig): Promise<string | null> => {
    try {
      const data = await apiFetch<{ report: SummaryReport }>("/api/summarizer/trigger", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupConfigId: group.id, send: false }),
      });
      setSelectedReportId(data.report.id);
      return data.report.id;
    } catch (e) {
      const message = e instanceof Error ? e.message : "";
      if (!message.includes("Tidak ada pesan baru")) throw e;
      const latest = reports.find((r) => r.groupId === group.id);
      if (latest) setSelectedReportId(latest.id);
      return latest?.id ?? null;
    }
  };

  /** Review Hasil: data diekstrak dulu, lalu kesimpulan mengikuti prompt kolom — tampil, belum terkirim. */
  const reviewHasil = async () => {
    if (!selectedGroup) return;
    try {
      await savePanel(selectedGroup);
      const reportId = await ensureAnalyzedReport(selectedGroup);
      if (!reportId) {
        toast.error("Belum ada data untuk direview. Kirim pesan di grup dulu.");
        return;
      }
      await apiFetch(`/api/reports/${reportId}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: promptDraft.trim() || undefined }),
      });
      toast.success("Review selesai — kesimpulan dari prompt Anda tampil di Hasil Rangkuman (belum terkirim)");
      await load();
      document.getElementById("hasil-rangkuman")?.scrollIntoView({ behavior: "smooth" });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Review gagal");
    }
  };

  /** Simpan & Kirim: simpan panel, ekstrak data, buat kesimpulan dari prompt, lalu kirim ke nomor tujuan (kosong = nomor bot). */
  const simpanDanKirim = async () => {
    if (!selectedGroup) return;
    setSendingPanel(true);
    try {
      await savePanel(selectedGroup);
      const reportId = await ensureAnalyzedReport(selectedGroup);
      if (!reportId) {
        toast.error("Belum ada data untuk dikirim. Kirim pesan di grup dulu.");
        return;
      }
      await apiFetch(`/api/reports/${reportId}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: promptDraft.trim() || undefined }),
      });
      const sent = await apiFetch<{ destination?: string }>(`/api/reports/${reportId}/resend`, { method: "POST" });
      setSelectedReportId(reportId);
      toast.success(`Rangkuman terkirim ke ${sent.destination || "WA"}`);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal mengirim rangkuman");
    } finally {
      setSendingPanel(false);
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

  const toggleTabulasi = () => {
    if (!selectedReport?.tabulasi?.length) {
      toast.error("Tidak ada pesan sumber yang bisa ditabulasi untuk laporan ini");
      return;
    }
    setShowTabulasi((v) => !v);
  };

  const exportPdf = async () => {
    if (!selectedReport?.tabulasi?.length) return;
    setExportingPdf(true);
    try {
      await exportTabulasiPdfClick(selectedReport);
      toast.success("PDF tabulasi diunduh");
    } catch {
      toast.error("Gagal membuat PDF");
    } finally {
      setExportingPdf(false);
    }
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
                  <option key={s.id} value={s.id}>{s.name} — {s.phoneNumber ?? "belum terhubung"} ({s.engine})</option>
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
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={groupQuery}
                onChange={(e) => setGroupQuery(e.target.value)}
                placeholder="Cari nama grup atau ID grup…"
                aria-label="Cari grup"
                className="pl-9"
              />
              <p className="mt-1 text-xs text-muted-foreground">
                {visibleRemoteGroups.length} dari {remoteGroups.length} grup · urut A–Z
              </p>
            </div>
          )}
          {remoteGroups.length > 0 && visibleRemoteGroups.length === 0 && (
            <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
              Tidak ada grup yang cocok dengan “{groupQuery}”.
            </p>
          )}
          {visibleRemoteGroups.length > 0 && (
            <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
              {visibleRemoteGroups.map((rg) => (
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
                  <tr
                    key={g.id}
                    onClick={() => setSelectedGroupId(g.id)}
                    className={cn("cursor-pointer border-b last:border-0 hover:bg-accent/50", g.id === selectedGroup?.id && "bg-accent/60")}
                    title="Klik untuk melihat prompt & hasil rangkuman grup ini"
                  >
                    <td className="px-4 py-3">
                      <p className="font-medium">{g.groupName}</p>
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
                        {runningId === g.id ? `Merangkum… ${runElapsed}s` : "Summarize Now"}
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
        <Card id="hasil-rangkuman" className="scroll-mt-20 xl:col-span-3">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle>Hasil Rangkuman AI</CardTitle>
              <div className="flex gap-2">
                <Button size="sm" variant={showTabulasi ? "default" : "outline"} onClick={toggleTabulasi} disabled={!selectedReport}><LayoutGrid /> Tabulasi</Button>
                <Button size="sm" variant="outline" onClick={exportCsv} disabled={!selectedReport}><Download /> Export CSV</Button>
                <Button size="sm" variant="outline" onClick={copyMarkdown} disabled={!selectedReport}><Copy /> Copy Markdown</Button>
                {selectedReport && !selectedReport.sentToWa && (
                  <Button size="sm" onClick={resendReport} disabled={resending}>
                    {resending ? <Loader2 className="animate-spin" /> : <Send />} Kirim ke WA
                  </Button>
                )}
              </div>
            </div>
            {selectedGroupReports.length > 0 && (
              <select
                value={selectedReport?.id ?? ""}
                onChange={(e) => setSelectedReportId(e.target.value)}
                className="mt-2 h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-label="Pilih laporan"
              >
                {selectedGroupReports.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.group?.groupName ?? "Grup"} — {new Date(r.createdAt).toLocaleString("id-ID")} {r.sentToWa ? "(terkirim ke WA)" : ""}
                  </option>
                ))}
              </select>
            )}
            <div className="mt-2 flex flex-wrap gap-2">
              <Input
                value={reportQuery}
                onChange={(e) => setReportQuery(e.target.value)}
                placeholder="Cari unit / penjual / isi laporan…"
                className="min-w-[200px] flex-1"
                aria-label="Cari isi laporan"
              />
              <Input type="date" value={reportFrom} onChange={(e) => setReportFrom(e.target.value)} className="w-[150px] font-mono tabular-nums" aria-label="Tanggal mulai" />
              <Input type="date" value={reportTo} onChange={(e) => setReportTo(e.target.value)} className="w-[150px] font-mono tabular-nums" aria-label="Tanggal akhir" />
            </div>
            {selectedReport && selectedReport.messageCount > 0 && (
              <p className="mt-2 font-mono text-[11px] tabular-nums text-muted-foreground">
                {selectedReport.messageCount} pesan dirangkum · ~{selectedReport.estimatedTokens.toLocaleString("id-ID")} token AI
              </p>
            )}
          </CardHeader>
          <CardContent className="p-0">
            {selectedReport?.conclusion && (
              <div className="px-6 pt-5">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Kesimpulan (prompt Anda)</p>
                <pre className="whitespace-pre-wrap rounded-lg border border-primary/30 bg-primary/5 p-4 font-mono text-xs leading-relaxed">{selectedReport.conclusion}</pre>
              </div>
            )}
            {selectedReport && showTabulasi && (
              <div className="px-6 pt-5">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Tabulasi pesan sumber — per pengirim (baris = pengirim, kolom = ringkasan isi)
                  </p>
                  <Button size="sm" variant="outline" onClick={exportPdf} disabled={exportingPdf}>
                    {exportingPdf ? <Loader2 className="animate-spin" /> : <FileText />} Export PDF
                  </Button>
                </div>
                <div className="overflow-x-auto rounded-lg border">
                  <table className="w-full min-w-[680px] text-sm">
                    <thead>
                      <tr className="border-b bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
                        <th className="px-4 py-3 font-semibold">Pengirim</th>
                        <th className="px-4 py-3 font-semibold">Jumlah Pesan</th>
                        <th className="px-4 py-3 font-semibold">Rentang Waktu</th>
                        <th className="px-4 py-3 font-semibold">Isi / Ringkasan Singkat</th>
                      </tr>
                    </thead>
                    <tbody>
                      {tabulasiBySender(selectedReport.tabulasi ?? []).map((g) => {
                        const first = g.rows[0];
                        const last = g.rows[g.rows.length - 1];
                        const withNote = g.rows.find((r) => r.aiVisionNote?.trim());
                        const fmt = (iso: string) =>
                          new Date(iso).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
                        return (
                          <tr key={g.label} className="border-b last:border-0 hover:bg-accent/50 align-top">
                            <td className="px-4 py-2.5">
                              <span className="font-medium">{g.label}</span>
                              {first?.senderNumber && (
                                <span className="block font-mono text-[11px] tabular-nums text-muted-foreground">{first.senderNumber}</span>
                              )}
                            </td>
                            <td className="px-4 py-2.5 font-mono tabular-nums">{g.rows.length}</td>
                            <td className="whitespace-nowrap px-4 py-2.5 font-mono tabular-nums text-muted-foreground">
                              {fmt(first?.timestamp ?? "")} – {fmt(last?.timestamp ?? "")}
                            </td>
                            <td className="px-4 py-2.5 text-muted-foreground">
                              {withNote?.aiVisionNote
                                ? withNote.aiVisionNote.slice(0, 160)
                                : g.rows.map((r) => r.content?.trim()).filter(Boolean).slice(0, 3).join(" · ").slice(0, 220) || "—"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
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
                        <td className="px-4 py-2.5 font-medium">{row.penjualDisplay ?? row.penjual}</td>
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
              <Label className="text-xs text-muted-foreground">Nomor WA penerima laporan — kosong = nomor bot sendiri</Label>
            </div>
            <div className="flex gap-2">
              <Input
                value={recipientDraft}
                onChange={(e) => setRecipientDraft(e.target.value)}
                placeholder="08123456789"
                inputMode="tel"
                className="font-mono tabular-nums"
                aria-label="Nomor WA penerima laporan"
              />
              <Button variant="outline" onClick={reviewHasil} disabled={!selectedGroup || runningId === selectedGroup?.id}>
                <Eye /> Review Hasil
              </Button>
            </div>
            <Button
              className="w-full"
              disabled={!selectedGroup || sendingPanel}
              onClick={simpanDanKirim}
            >
              {sendingPanel ? <Loader2 className="animate-spin" /> : <Send />} Simpan &amp; Kirim ke WA
            </Button>
            <p className="text-[11px] text-muted-foreground">
              Review Hasil menjalankan analisa dari prompt di kolom ini (belum terkirim).
              Simpan &amp; Kirim menyimpan prompt + nomor (polos 08… otomatis dinormalisasi), merangkum, lalu mengirim.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

