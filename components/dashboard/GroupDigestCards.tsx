"use client";

import useSWR from "swr";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface StatsPayload {
  ok: boolean;
  stats: {
    totalToday: number;
    totalAll: number;
    importantToday: number;
    mediaToday: { image: number; video: number; audio: number; document: number };
    topSenders: Array<{ name: string; count: number }>;
  } | null;
  important: Array<{
    id: string;
    senderName: string;
    content: string;
    messageType: string;
    timestamp: string;
  }>;
  digests: Array<{
    groupId: string;
    groupName: string;
    groupJid: string;
    digest: { markdownSummary: string; createdAt: string } | null;
  }>;
}

async function fetcher(url: string): Promise<StatsPayload> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/**
 * Kartu ringkasan grup live (/aiapp): membaca agregat SQL + digest
 * terakhir yang di-cache server 10 detik, di-refresh SWR tiap 10 detik.
 * Tidak ada pemrosesan chat mentah / panggilan LLM di jalur ini.
 */
export function GroupDigestCards() {
  const { data, error, isLoading } = useSWR<StatsPayload>("/api/groups/stats", fetcher, {
    refreshInterval: 10_000,
  });

  if (isLoading) {
    return <div className="h-36 animate-pulse rounded-lg bg-muted" aria-busy="true" />;
  }
  if (error || !data?.stats) {
    return (
      <Card>
        <CardContent className="py-6 text-sm text-muted-foreground">
          Statistik grup belum bisa dimuat. Coba muat ulang sebentar lagi.
        </CardContent>
      </Card>
    );
  }

  const { stats, important, digests } = data;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Aktivitas Grup Hari Ini</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Badge variant="outline">Total pesan hari ini: {stats.totalToday}</Badge>
            <Badge variant="outline">Total tersimpan: {stats.totalAll}</Badge>
            <Badge variant="outline">Penting hari ini: {stats.importantToday}</Badge>
            <Badge variant="outline">
              Media: {stats.mediaToday.image} gambar · {stats.mediaToday.video} video ·{" "}
              {stats.mediaToday.audio} VN · {stats.mediaToday.document} dokumen
            </Badge>
          </div>
          {stats.topSenders.length > 0 && (
            <p className="text-sm text-muted-foreground">
              Pengirim teraktif:{" "}
              {stats.topSenders.map((t) => `${t.name} (${t.count})`).join(", ")}
            </p>
          )}
          {important.length > 0 && (
            <div>
              <p className="mb-1 text-sm font-medium">Pesan penting terbaru</p>
              <ul className="space-y-1 text-sm text-muted-foreground">
                {important.slice(0, 5).map((m) => (
                  <li key={m.id} className="line-clamp-1">
                    <span className="font-medium text-foreground">{m.senderName}:</span>{" "}
                    {m.content.slice(0, 140)}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        {digests.map((d) => (
          <Card key={d.groupId}>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">{d.groupName}</CardTitle>
            </CardHeader>
            <CardContent>
              {d.digest ? (
                <pre className="line-clamp-[12] whitespace-pre-wrap font-sans text-sm text-muted-foreground">
                  {d.digest.markdownSummary}
                </pre>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Belum ada ringkasan untuk grup ini.
                </p>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
