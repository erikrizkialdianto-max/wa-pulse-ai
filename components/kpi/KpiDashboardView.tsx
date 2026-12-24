"use client";

import { useEffect, useState } from "react";
import { Gauge, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { apiFetch, type KpiSyncRecordRow } from "@/types/whatsapp";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export function KpiDashboardView() {
  const [records, setRecords] = useState<KpiSyncRecordRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [periode, setPeriode] = useState<string>("");
  const [perusahaan, setPerusahaan] = useState<string>("");
  const [syncing, setSyncing] = useState(false);

  const syncFromCakrahr = async () => {
    const targetPeriode = periode || periodes[0] || new Date().toISOString().slice(0, 7);
    setSyncing(true);
    try {
      const data = await apiFetch<{ ok: boolean; results?: Array<{ ok: boolean; written?: number }> }>(
        "/api/kpi-sync/trigger",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ periode: targetPeriode }),
        },
      );
      const written = (data.results ?? []).reduce((acc, r) => acc + (r.ok ? (r.written ?? 0) : 0), 0);
      toast.success(`Sinkron KPI ${targetPeriode} selesai — ${written} record diperbarui`);
      await loadRecords();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Sinkron dari CakraHR gagal");
    } finally {
      setSyncing(false);
    }
  };

  const loadRecords = async () => {
    try {
      const data = await apiFetch<{ records: KpiSyncRecordRow[] }>("/api/kpi-sync");
      setRecords(data.records);
      setPeriode((prev) => prev || data.records[0]?.periode || "");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal memuat data KPI");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadRecords();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const periodes = [...new Set(records.map((r) => r.periode))].sort().reverse();

  const perusahaanOptions = [...new Set(records.map((r) => r.perusahaan).filter(Boolean))].sort();

  const visible = records.filter(
    (r) => (!periode || r.periode === periode) && (!perusahaan || r.perusahaan === perusahaan),
  );

  const syncTimes = visible.map((r) => new Date(r.updatedAt).getTime()).filter((t) => Number.isFinite(t));
  const lastSyncAt = syncTimes.length ? new Date(Math.max(...syncTimes)) : null;

  const avgOf = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0);
  const summary = {
    total: visible.length,
    avgKpi: avgOf(visible.map((r) => r.rataRataKpiHarian)),
    avgFinal: avgOf(visible.map((r) => r.skorKpiFinal)),
    pending: visible.filter((r) => r.statusApproval === "pending").length,
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold uppercase tracking-wide">KPI CakraHR</h1>
          <p className="mt-1 text-sm text-muted-foreground">Data KPI karyawan yang tersinkron dari CakraHR ke WA-Pulse.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            value={perusahaan}
            onChange={(e) => setPerusahaan(e.target.value)}
            className="h-9 rounded-md border border-input bg-background px-3 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label="Filter perusahaan"
          >
            <option value="">Semua perusahaan</option>
            {perusahaanOptions.map((p) => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>
          <div className="flex flex-col items-end gap-1">
            <Button onClick={syncFromCakrahr} disabled={syncing}>
              {syncing ? <Loader2 className="animate-spin" /> : <RefreshCw />} {syncing ? "Menyinkron…" : "Sync dari CakraHR"}
            </Button>
            <span className="text-[11px] tabular-nums text-muted-foreground">
              {lastSyncAt
                ? `Terakhir disinkron: ${lastSyncAt.toLocaleString("id-ID")}`
                : "Belum pernah disinkron"}
            </span>
          </div>
          <select
            value={periode}
            onChange={(e) => setPeriode(e.target.value)}
            className="h-9 rounded-md border border-input bg-background px-3 font-mono text-sm tabular-nums shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label="Filter periode"
          >
            <option value="">Semua periode</option>
            {periodes.map((p) => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>
        </div>
      </div>

      {lastSyncAt && Date.now() - lastSyncAt.getTime() > 36 * 3_600_000 && (
        <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-600 dark:text-amber-400">
          Data terakhir disinkron {lastSyncAt.toLocaleString("id-ID")} dari CakraHR. Angka di bawah bisa
          tertinggal dari kondisi live CakraHR — klik Sync dari CakraHR untuk
          memperbarui.
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: "Total Karyawan", value: String(summary.total) },
          { label: "Rata-rata KPI Harian", value: summary.avgKpi.toFixed(1) },
          { label: "Rata-rata Skor Final", value: summary.avgFinal.toFixed(1) },
          { label: "Status Pending", value: String(summary.pending) },
        ].map((card) => (
          <Card key={card.label}>
            <CardContent className="p-5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{card.label}</p>
                <Gauge className="size-4 text-primary" />
              </div>
              <p className="mt-2 font-mono text-2xl font-bold tabular-nums">{card.value}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader><CardTitle>Data KPI per Karyawan{periode ? ` — Periode ${periode}` : ""}</CardTitle></CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="h-40 animate-pulse bg-muted" />
          ) : visible.length === 0 ? (
            <p className="px-6 py-12 text-center text-sm text-muted-foreground">
              Belum ada data KPI tersinkron untuk periode ini. Push KPI dari CakraHR (laporan → Kirim KPI) untuk mengisinya.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] text-sm">
                <thead>
                  <tr className="border-b bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <th className="px-4 py-3 font-semibold">NIK</th>
                    <th className="px-4 py-3 font-semibold">Nama</th>
                    <th className="px-4 py-3 font-semibold">Perusahaan</th>
                    <th className="px-4 py-3 font-semibold">Periode</th>
                    <th className="px-4 py-3 text-right font-semibold">Hadir</th>
                    <th className="px-4 py-3 text-right font-semibold">Dinas Luar</th>
                    <th className="px-4 py-3 text-right font-semibold">Terlambat (mnt)</th>
                    <th className="px-4 py-3 text-right font-semibold">Rata-rata KPI</th>
                    <th className="px-4 py-3 text-right font-semibold">Skor Final</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((r) => (
                    <tr key={r.id} className="border-b last:border-0 hover:bg-accent/50">
                      <td className="px-4 py-2.5 font-mono tabular-nums">{r.nik}</td>
                      <td className="px-4 py-2.5 font-medium">{r.nama}</td>
                      <td className="px-4 py-2.5 text-muted-foreground">{r.perusahaan || "—"}</td>
                      <td className="px-4 py-2.5 font-mono tabular-nums">{r.periode}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">{r.hariKerjaHadir}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">{r.hariDinasLuar}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">{r.totalMenitTerlambat}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">{r.rataRataKpiHarian.toFixed(1)}</td>
                      <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums">{r.skorKpiFinal.toFixed(1)}</td>
                      <td className="px-4 py-2.5">
                        <Badge variant={r.statusApproval === "pending" ? "amber" : "working"}>{r.statusApproval}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
