"use client";

import { useEffect, useMemo, useState } from "react";
import { Copy, FileText, Image as ImageIcon, Music, Pause, Play, Search, Video } from "lucide-react";
import { toast } from "sonner";
import { apiFetch, type GroupConfig, type MessageLogRow, type MessageType } from "@/types/whatsapp";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn, formatDateTime } from "@/lib/utils";

const FILTERS: Array<{ label: string; value: MessageType | "ALL" | "MEDIA" }> = [
  { label: "Semua", value: "ALL" },
  { label: "Teks", value: "TEXT" },
  { label: "Gambar", value: "IMAGE" },
  { label: "Video", value: "VIDEO" },
  { label: "Audio", value: "AUDIO" },
  { label: "Dokumen", value: "DOCUMENT" },
  { label: "Media", value: "MEDIA" },
];

function TypeBadge({ type }: { type: MessageType }) {
  const variant = type === "TEXT" ? "secondary" : type === "IMAGE" ? "working" : type === "VIDEO" ? "amber" : "outline";
  return <Badge variant={variant}>{type}</Badge>;
}

/** ID grup (format lama 628xxx-... atau baru 120363...) — tampilkan nama grupnya, bukan ID. */
function isGroupIdLike(value: string | null | undefined): boolean {
  const v = (value ?? "").trim();
  return /^\d+-\d+$/.test(v) || /^120363\d+$/.test(v) || /@g\.us$/.test(v);
}

export function LiveLogsView() {
  const [messages, setMessages] = useState<MessageLogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["value"]>("ALL");
  const [paused, setPaused] = useState(false);
  const [payloadFor, setPayloadFor] = useState<MessageLogRow | null>(null);
  const [groupFilter, setGroupFilter] = useState<string>("ALL");
  const [groupOptions, setGroupOptions] = useState<Array<{ jid: string; name: string }>>([]);

  useEffect(() => {
    apiFetch<{ groups: GroupConfig[] }>("/api/groups")
      .then((d) => setGroupOptions(d.groups.map((g) => ({ jid: g.groupJid, name: g.groupName }))))
      .catch(() => null);
  }, []);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        // Default API: hari ini 00.00–24.00 WIB (backlog sync-history
        // hari ini termasuk karena batas pairing = awal hari).
        const params = new URLSearchParams({ limit: "200" });
        if (groupFilter !== "ALL") params.set("groupJid", groupFilter);
        if (filter !== "ALL") params.set("type", filter);
        const qs = params.toString();
        const data = await apiFetch<{ messages: MessageLogRow[] }>(`/api/messages?${qs}`);
        if (alive) setMessages(data.messages);
      } catch {
        /* polling berikutnya mencoba lagi */
      } finally {
        if (alive) setLoading(false);
      }
    };
    load();
    const t = setInterval(() => { if (!paused) load(); }, 5000);
    return () => { alive = false; clearInterval(t); };
  }, [paused, groupFilter, filter]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return messages.filter((m) => {
      if (groupFilter !== "ALL" && m.groupJid !== groupFilter) return false;
      if (filter === "MEDIA" && m.messageType === "TEXT") return false;
      if (filter !== "ALL" && filter !== "MEDIA" && m.messageType !== filter) return false;
      if (!q) return true;
      return `${m.senderName} ${m.senderNumber} ${m.content}`.toLowerCase().includes(q);
    });
  }, [messages, query, filter, groupFilter]);

  const copyPayload = async (m: MessageLogRow) => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(m, null, 2));
      toast.success("Payload disalin");
    } catch {
      toast.error("Clipboard tidak tersedia");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold uppercase tracking-wide">Live Logs</h1>
          <p className="mt-1 text-sm text-muted-foreground">Aliran pesan masuk dari semua grup terpantau — diperbarui tiap 5 detik.</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => setPaused((v) => !v)}>
          {paused ? <Play /> : <Pause />} {paused ? "Lanjutkan stream" : "Jeda stream"}
        </Button>
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-[240px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Cari pengirim atau isi pesan…" className="pl-9" />
            </div>
            <select
              value={groupFilter}
              onChange={(e) => setGroupFilter(e.target.value)}
              className="h-9 rounded-md border border-input bg-background px-3 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label="Filter grup"
              title="Tampilkan pesan dari satu grup saja"
            >
              <option value="ALL">Semua Grup</option>
              {groupOptions.map((g) => (
                <option key={g.jid} value={g.jid}>{g.name}</option>
              ))}
            </select>
            <div className="flex flex-wrap gap-1.5">
              {FILTERS.map((f) => (
                <button
                  key={f.value}
                  onClick={() => setFilter(f.value)}
                  className={cn(
                    "rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors",
                    filter === f.value
                      ? "border-emerald-500 bg-emerald-500 text-emerald-950"
                      : "border-border bg-background text-muted-foreground hover:bg-accent",
                  )}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-2">
          {loading ? (
            Array.from({ length: 5 }).map((_, i) => <div key={i} className="h-20 animate-pulse rounded-lg bg-muted" />)
          ) : visible.length === 0 ? (
            <div className="rounded-lg border border-dashed p-10 text-center">
              <p className="font-medium">Tidak ada pesan yang cocok</p>
              <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">
                Coba kata kunci atau filter lain — atau memang belum ada pesan masuk pada filter ini.
              </p>
            </div>
          ) : (
            visible.map((m) => (
              <div key={m.id} className="flex items-start gap-3 rounded-lg border p-3 hover:bg-accent/40">
                {m.messageType === "IMAGE" && m.mediaUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={m.mediaUrl} alt="" className="size-12 shrink-0 rounded-md object-cover" />
                ) : m.messageType === "VIDEO" ? (
                  <span className={`flex size-12 shrink-0 items-center justify-center rounded-md ${m.mediaUrl ? "bg-amber-500/10 text-amber-500" : "bg-muted text-muted-foreground"}`}><Video className="size-5" /></span>
                ) : m.messageType === "AUDIO" ? (
                  <span className={`flex size-12 shrink-0 items-center justify-center rounded-md ${m.mediaUrl ? "bg-sky-500/10 text-sky-500" : "bg-muted text-muted-foreground"}`}><Music className="size-5" /></span>
                ) : m.messageType === "IMAGE" ? (
                  <span className="flex size-12 shrink-0 items-center justify-center rounded-md bg-emerald-500/10 text-emerald-500"><ImageIcon className="size-5" /></span>
                ) : (
                  <span className="flex size-12 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground"><FileText className="size-5" /></span>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-medium">{isGroupIdLike(m.senderName) ? (groupOptions.find((g) => g.jid === m.groupJid)?.name ?? "Anggota grup") : m.senderName}</p>
                    {!isGroupIdLike(m.senderNumber) && m.senderNumber !== m.senderName && (
                      <span className="font-mono text-[11px] tabular-nums text-muted-foreground">{m.senderNumber}</span>
                    )}
                    <TypeBadge type={m.messageType} />
                    <Badge variant="outline">{groupOptions.find((g) => g.jid === m.groupJid)?.name ?? "Grup"}</Badge>
                    {!m.isSummarized && <Badge variant="amber">Belum dirangkum</Badge>}
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground">{m.content}</p>
                  {m.aiVisionNote && (
                    <p className="mt-0.5 line-clamp-1 text-xs italic text-emerald-600 dark:text-emerald-400">AI: {m.aiVisionNote}</p>
                  )}
                  {m.messageType === "VIDEO" && m.mediaUrl && (
                    <video src={m.mediaUrl} controls preload="metadata" className="mt-2 max-h-52 w-full max-w-sm rounded-md border bg-black" />
                  )}
                  {m.messageType === "AUDIO" && m.mediaUrl && (
                    <audio src={m.mediaUrl} controls preload="metadata" className="mt-2 w-full max-w-sm" />
                  )}
                  <p className="mt-1 font-mono text-[11px] tabular-nums text-muted-foreground">
                    {formatDateTime(m.timestamp)} · {groupOptions.find((g) => g.jid === m.groupJid)?.name ?? "Grup"}
                  </p>
                </div>
                <Button size="sm" variant="outline" onClick={() => setPayloadFor(m)}>Payload</Button>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Dialog open={!!payloadFor} onOpenChange={(open) => { if (!open) setPayloadFor(null); }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>JSON Payload Viewer</DialogTitle>
            <DialogDescription>Data pesan tersimpan apa adanya untuk integrasi/debug.</DialogDescription>
          </DialogHeader>
          {payloadFor && (
            <>
              <pre className="max-h-[50vh] overflow-auto rounded-lg border bg-slate-950 p-4 font-mono text-xs text-slate-100">
                {JSON.stringify(payloadFor, null, 2)}
              </pre>
              <div className="flex justify-end">
                <Button size="sm" onClick={() => copyPayload(payloadFor)}>
                  <Copy /> Salin JSON
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
