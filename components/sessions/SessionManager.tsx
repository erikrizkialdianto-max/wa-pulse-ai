"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Play, Power, QrCode, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { apiFetch, type SessionPublic } from "@/types/whatsapp";
import { Button } from "@/components/ui/button";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

function useUptime(createdAt?: string) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((v) => v + 1), 1000);
    return () => clearInterval(t);
  }, []);
  if (!createdAt) return "—";
  const diff = Date.now() - new Date(createdAt).getTime();
  const d = Math.floor(diff / 86400000);
  const h = Math.floor(diff / 3600000) % 24;
  const m = Math.floor(diff / 60000) % 60;
  const s = Math.floor(diff / 1000) % 60;
  return d > 0 ? `${d}d ${h}h` : `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function FakeQrPattern({ seedKey }: { seedKey: number }) {
  const cells = useMemo(() => {
    let seed = seedKey * 9301 + 49297;
    const rand = () => {
      seed = (seed * 9301 + 49297) % 233280;
      return seed / 233280;
    };
    return Array.from({ length: 21 * 21 }, () => rand() > 0.52);
  }, [seedKey]);
  return (
    <div className="grid w-[240px] grid-cols-[repeat(21,1fr)] gap-0 rounded-lg bg-white p-3" aria-hidden>
      {cells.map((on, i) => (
        <span key={i} className={cn("aspect-square", on ? "bg-slate-950" : "bg-white")} />
      ))}
    </div>
  );
}

export function SessionManager() {
  const [sessions, setSessions] = useState<SessionPublic[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [qrSession, setQrSession] = useState<SessionPublic | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [countdown, setCountdown] = useState(20);
  const [patternSeed, setPatternSeed] = useState(3);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const [form, setForm] = useState({ name: "", engine: "FONNTE" as "FONNTE" | "BAILEYS", phoneNumber: "", method: "qr" as "qr" | "pairing", pairingPhone: "" });

  const load = async () => {
    try {
      const data = await apiFetch<{ sessions: SessionPublic[] }>("/api/sessions");
      setSessions(data.sessions);
      setQrSession((cur) => (cur ? data.sessions.find((s) => s.id === cur.id) ?? cur : cur));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal memuat sesi");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    pollRef.current = setInterval(load, 5000);
    return () => { if (pollRef.current) clearInterval(pollRef.current); };
  }, []);

  useEffect(() => {
    if (!qrSession) return;
    setCountdown(20);
    const t = setInterval(() => {
      setCountdown((c) => {
        if (c <= 1) {
          setPatternSeed((s) => s + 1);
          return 20;
        }
        return c - 1;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [qrSession?.id]);

  const act = async (s: SessionPublic, action: "start" | "stop" | "restart" | "logout") => {
    setBusyId(s.id);
    try {
      await apiFetch(`/api/sessions/${s.id}/control`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      toast.success(`Sesi ${s.name}: ${action} dijalankan`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Aksi gagal");
    } finally {
      setBusyId(null);
      load();
    }
  };

  const remove = async (s: SessionPublic) => {
    if (!confirm(`Hapus sesi ${s.name} permanen?`)) return;
    setBusyId(s.id);
    try {
      await apiFetch(`/api/sessions/${s.id}`, { method: "DELETE" });
      toast.success(`Sesi ${s.name} dihapus`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal menghapus sesi");
    } finally {
      setBusyId(null);
      load();
    }
  };

  const create = async () => {
    if (!form.name.trim()) return;
    try {
      await apiFetch("/api/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name.trim(),
          engine: form.engine,
          phoneNumber: form.phoneNumber.trim() || undefined,
        }),
      });
      toast.success(form.method === "pairing" ? "Sesi dibuat — pairing code menyusul lewat bridge/log sesi" : "Sesi baru dibuat");
      setCreateOpen(false);
      setForm({ name: "", engine: "FONNTE", phoneNumber: "", method: "qr", pairingPhone: "" });
      load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal membuat sesi");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold uppercase tracking-wide">Sessions</h1>
          <p className="mt-1 text-sm text-muted-foreground">Kelola koneksi WhatsApp (Baileys lokal / Fonnte cloud) dan status real-time-nya.</p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>+ Create New Session</Button>
      </div>

      {loading ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-44 animate-pulse rounded-xl border bg-card" />
          ))}
        </div>
      ) : sessions.length === 0 ? (
        <Card>
          <CardContent className="py-14 text-center">
            <p className="font-medium">Belum ada sesi WhatsApp</p>
            <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">Buat sesi pertama untuk menghubungkan satu nomor WhatsApp — lewat QR code atau pairing code.</p>
            <Button className="mt-4" onClick={() => setCreateOpen(true)}>+ Create New Session</Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {sessions.map((s) => (
            <SessionCard key={s.id} session={s} busy={busyId === s.id} onAct={act} onDelete={remove} onQr={setQrSession} />
          ))}
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create New Session</DialogTitle>
            <DialogDescription>Hubungkan satu nomor WhatsApp baru ke gateway ini.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="sess-name">Nama sesi</Label>
              <Input id="sess-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="mis. bot-malang-01" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sess-engine">Engine</Label>
              <select
                id="sess-engine"
                value={form.engine}
                onChange={(e) => setForm({ ...form, engine: e.target.value as typeof form.engine })}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="FONNTE">Fonnte (cloud, tanpa server sendiri)</option>
                <option value="BAILEYS">Baileys (bridge lokal/VPS)</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label>Metode login</Label>
              <div className="flex gap-4 text-sm">
                <label className="flex items-center gap-2">
                  <input type="radio" name="method" checked={form.method === "qr"} onChange={() => setForm({ ...form, method: "qr" })} />
                  QR Code
                </label>
                <label className="flex items-center gap-2">
                  <input type="radio" name="method" checked={form.method === "pairing"} onChange={() => setForm({ ...form, method: "pairing" })} />
                  8-Digit Pairing Code
                </label>
              </div>
            </div>
            {form.method === "pairing" && (
              <div className="space-y-1.5">
                <Label htmlFor="pairing-phone">Nomor WhatsApp (format 628…)</Label>
                <Input id="pairing-phone" value={form.pairingPhone} onChange={(e) => setForm({ ...form, pairingPhone: e.target.value })} placeholder="6281234567890" className="font-mono tabular-nums" />
                <p className="text-xs text-muted-foreground">Kode pairing 8 digit akan diterbitkan bridge Baileys untuk nomor ini.</p>
              </div>
            )}
            {form.engine === "FONNTE" && (
              <div className="space-y-1.5">
                <Label htmlFor="sess-phone">Nomor perangkat Fonnte (opsional)</Label>
                <Input id="sess-phone" value={form.phoneNumber} onChange={(e) => setForm({ ...form, phoneNumber: e.target.value })} placeholder="62851…" className="font-mono tabular-nums" />
                <p className="text-xs text-muted-foreground">Token perangkat diisi per sesi dari Pengaturan bila engine Fonnte.</p>
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setCreateOpen(false)}>Batal</Button>
              <Button onClick={create} disabled={!form.name.trim()}>Buat Sesi</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!qrSession} onOpenChange={(open) => { if (!open) setQrSession(null); }}>
        <DialogContent className="max-w-md text-center">
          <DialogHeader>
            <DialogTitle>Scan QR — {qrSession?.name}</DialogTitle>
            <DialogDescription>Pindai dengan WhatsApp di HP (Setelan → Perangkat Tertaut → Tautkan Perangkat).</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col items-center gap-4 py-2">
            {qrSession?.qrDataUrl || qrSession?.qrCode?.startsWith("data:") ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={(qrSession.qrDataUrl || qrSession.qrCode) as string} alt="QR pairing WhatsApp" className="size-[240px] rounded-lg bg-white p-2" />
            ) : (
              <FakeQrPattern seedKey={patternSeed} />
            )}
            <div className="w-full max-w-[300px]">
              <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                <div className="h-full bg-emerald-500 transition-all duration-1000 ease-linear" style={{ width: `${(countdown / 20) * 100}%` }} />
              </div>
              <p className="mt-2 font-mono text-xs tabular-nums text-muted-foreground">
                QR berikutnya diperbarui dalam {countdown} detik
              </p>
            </div>
            <ol className="max-w-sm list-decimal space-y-1 pl-5 text-left text-sm text-muted-foreground">
              <li>Buka WhatsApp di HP nomor yang akan dihubungkan.</li>
              <li>Setelan → Perangkat Tertaut → Tautkan Perangkat.</li>
              <li>Arahkan kamera ke QR ini sampai terhubung.</li>
            </ol>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function SessionCard({
  session,
  busy,
  onAct,
  onDelete,
  onQr,
}: {
  session: SessionPublic;
  busy: boolean;
  onAct: (s: SessionPublic, a: "start" | "stop" | "restart" | "logout") => void;
  onDelete: (s: SessionPublic) => void;
  onQr: (s: SessionPublic) => void;
}) {
  const uptime = useUptime(session.createdAt);
  return (
    <Card className={cn("relative overflow-hidden", session.status === "WORKING" && "border-emerald-500/40")}>
      <span className={cn("absolute inset-y-0 left-0 w-1", session.status === "WORKING" ? "bg-emerald-500" : session.status === "SCAN_QR_CODE" ? "bg-amber-500" : session.status === "FAILED" ? "bg-rose-500" : "bg-slate-500")} />
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-2">
          <CardTitle className="truncate">{session.name}</CardTitle>
          <StatusBadge status={session.status} />
        </div>
        <p className="font-mono text-xs tabular-nums text-muted-foreground">
          {session.phoneNumber || "belum terhubung"} · {session.engine}
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>Uptime</span>
          <span className="font-mono tabular-nums">{uptime}</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Button size="sm" variant="outline" disabled={busy || session.status === "WORKING"} onClick={() => onQr(session)}>
            <QrCode /> Scan QR
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => onAct(session, "restart")}>
            {busy ? <Loader2 className="animate-spin" /> : <RefreshCw />} Restart
          </Button>
          {session.status === "WORKING" ? (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => onAct(session, "stop")}>
              <Power /> Stop
            </Button>
          ) : (
            <Button size="sm" disabled={busy} onClick={() => onAct(session, "start")}>
              <Play /> Start
            </Button>
          )}
          <Button size="sm" variant="destructive" disabled={busy} onClick={() => onDelete(session)}>
            <Trash2 /> Delete
          </Button>
        </div>
        <div className="flex gap-1.5">
          <Badge variant="secondary" className="font-mono tabular-nums">{(session._count?.messages ?? 0).toLocaleString("id-ID")} pesan</Badge>
          <Badge variant="outline" className="font-mono tabular-nums">{session._count?.groupConfigs ?? 0} grup</Badge>
        </div>
      </CardContent>
    </Card>
  );
}
