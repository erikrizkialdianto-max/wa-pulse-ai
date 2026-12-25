"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { MessageSquare, Radio, Sparkles, Webhook } from "lucide-react";
import { toast } from "sonner";
import { apiFetch, type MessageLogRow, type StatusResponse } from "@/types/whatsapp";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { formatDateTime } from "@/lib/utils";
import { GroupDigestCards } from "@/components/dashboard/GroupDigestCards";

function SkeletonCard() {
  return (
    <div className="rounded-xl border bg-card p-5">
      <div className="h-3 w-24 animate-pulse rounded bg-muted" />
      <div className="mt-3 h-8 w-32 animate-pulse rounded bg-muted" />
      <div className="mt-2 h-3 w-20 animate-pulse rounded bg-muted" />
    </div>
  );
}

export function OverviewView() {
  const [data, setData] = useState<StatusResponse | null>(null);
  const [recent, setRecent] = useState<MessageLogRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    // Kedua fetch TIDAK diikat Promise.all: saat soket baru terhubung,
    // antrean history-sync membuat satu endpoint lambat — halaman harus
    // menampilkan yang sudah siap, bukan skeleton sampai keduanya selesai.
    const loadStatus = async () => {
      try {
        const status = await apiFetch<StatusResponse>("/api/status");
        if (alive) setData(status);
      } catch (e) {
        if (alive) toast.error(e instanceof Error ? e.message : "Gagal memuat ringkasan");
      } finally {
        if (alive) setLoading(false);
      }
    };
    const loadMessages = async () => {
      try {
        const messages = await apiFetch<{ messages: MessageLogRow[] }>("/api/messages?limit=6");
        if (alive) setRecent(messages.messages);
      } catch {
        /* pesan terbaru menyusul pada polling berikutnya */
      }
    };
    const load = () => { void loadStatus(); void loadMessages(); };
    load();
    const t = setInterval(load, 15000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  const maxChart = useMemo(
    () => Math.max(1, ...((data?.chart ?? []).map((d) => d.inbound))),
    [data],
  );

  const kpis = data
    ? [
        { label: "Active Sessions", value: data.kpi.activeSessions, hint: "Sesi WhatsApp terhubung", icon: Radio },
        { label: "Messages Captured Today", value: `${data.kpi.messagesToday.toLocaleString("id-ID")} pesan`, hint: "Dari semua grup terpantau", icon: MessageSquare },
        { label: "AI Summaries Generated", value: data.kpi.summariesGenerated.toLocaleString("id-ID"), hint: "Laporan tersimpan di database", icon: Sparkles },
        { label: "Webhook Delivery Rate", value: `${data.kpi.webhookDeliveryRate}%`, hint: "Hanya laporan sesi aktif (bukan STOPPED)", icon: Webhook },
      ]
    : [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-extrabold uppercase tracking-wide">Overview</h1>
        <p className="mt-1 text-sm text-muted-foreground">Ringkasan operasional gateway WhatsApp dan AI summarizer — data langsung dari database.</p>
      </div>

      <GroupDigestCards />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {loading && !data
          ? Array.from({ length: 4 }).map((_, i) => <SkeletonCard key={i} />)
          : kpis.map((kpi) => {
              const Icon = kpi.icon;
              return (
                <Card key={kpi.label}>
                  <CardContent className="p-5">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{kpi.label}</p>
                      <Icon className="size-4 text-emerald-500" />
                    </div>
                    <p className="mt-2 font-mono text-2xl font-bold tabular-nums">{kpi.value}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{kpi.hint}</p>
                  </CardContent>
                </Card>
              );
            })}
      </div>

      <div className="grid gap-4 xl:grid-cols-5">
        <Card className="xl:col-span-3">
          <CardHeader>
            <CardTitle>Trafik pesan 7 hari terakhir</CardTitle>
            <p className="text-xs text-muted-foreground">
              <span className="mr-3 inline-flex items-center gap-1.5"><span className="inline-block size-2.5 rounded-sm bg-emerald-500" /> Pesan masuk</span>
              <span className="inline-flex items-center gap-1.5"><span className="inline-block size-2.5 rounded-sm bg-slate-500" /> Rangkuman terkirim</span>
            </p>
          </CardHeader>
          <CardContent>
            {loading && !data ? (
              <div className="h-48 animate-pulse rounded-lg bg-muted" />
            ) : (
              <div className="flex h-48 items-end gap-3 border-b border-border pb-0 pt-4" role="img" aria-label="Grafik trafik pesan tujuh hari terakhir">
                {(data?.chart ?? []).map((d) => (
                  <div key={d.date} className="flex flex-1 flex-col items-center justify-end gap-1.5" title={`${d.date}: ${d.inbound} masuk, ${d.outbound} rangkuman`}>
                    <div className="flex w-full items-end justify-center gap-1">
                      <div className="w-3 rounded-t bg-emerald-500 transition-all" style={{ height: `${Math.max(3, (d.inbound / maxChart) * 150)}px` }} />
                      <div className="w-3 rounded-t bg-slate-500 transition-all" style={{ height: `${Math.max(3, (d.outbound / maxChart) * 150)}px` }} />
                    </div>
                    <span className="font-mono text-[10px] tabular-nums text-muted-foreground">{d.date.slice(5)}</span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader>
            <CardTitle>Status sesi cepat</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {loading && !data ? (
              <div className="h-24 animate-pulse rounded-lg bg-muted" />
            ) : (data?.sessions ?? []).length === 0 ? (
              <div className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
                Belum ada sesi. <Link href="/sessions" className="font-medium text-emerald-500 hover:underline">Buat sesi pertama</Link>
              </div>
            ) : (
              (data?.sessions ?? []).map((s) => (
                <div key={s.id} className="flex items-center gap-3 rounded-lg border p-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{s.name}</p>
                    <p className="truncate font-mono text-xs tabular-nums text-muted-foreground">{s.phoneNumber || "belum terhubung"}</p>
                  </div>
                  <StatusBadge status={s.status} />
                  <Button asChild variant="outline" size="sm">
                    <Link href="/sessions">Kelola</Link>
                  </Button>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Pesan terbaru</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {recent.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Belum ada pesan tersimpan. Pesan grup akan muncul di sini begitu bot menerima pesan.</p>
          ) : (
            recent.map((m) => (
              <div key={m.id} className="flex items-start gap-3 rounded-lg border p-3">
                <Badge variant="secondary">{m.messageType}</Badge>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm">
                    <span className="font-medium">{m.senderName}</span>
                    <span className="ml-2 font-mono text-xs tabular-nums text-muted-foreground">{formatDateTime(m.timestamp)}</span>
                  </p>
                  <p className="truncate text-sm text-muted-foreground">{m.content}</p>
                </div>
                {m.isSummarized ? <Badge variant="outline">Terangkum</Badge> : <Badge variant="amber">Baru</Badge>}
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
