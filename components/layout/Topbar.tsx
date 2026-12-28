"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Bell, ChevronRight, Loader2, LogOut, Menu, Moon, PanelLeft, Sun, User } from "lucide-react";
import { apiFetch, type SessionPublic } from "@/types/whatsapp";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const LABELS: Record<string, string> = {
  overview: "Overview",
  sessions: "Sessions",
  summarizer: "AI Summarizer",
  logs: "Live Logs",
  kpi: "KPI CakraHR",
  webhooks: "Webhooks & API",
  settings: "Settings",
  login: "Login",
};

interface AlertItem {
  id: string;
  title: string;
  message: string;
  tone: "amber" | "rose";
}

export function Topbar({
  onMenu,
  onToggleCollapse,
}: {
  onMenu: () => void;
  onToggleCollapse: () => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [dark, setDark] = useState(true);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  // Badge pesan baru hari ini (sesi aktif), dibandingkan dengan jumlah
  // terakhir yang dilihat browser ini (localStorage per hari WIB).
  const [newToday, setNewToday] = useState(0);
  const todayCountRef = useRef(0);
  const newTodayRef = useRef(0);
  const markMessagesSeen = useCallback(() => {
    const key = `wa-seen-msgs:${new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" })}`;
    try { localStorage.setItem(key, String(todayCountRef.current)); } catch { /* abaikan */ }
    newTodayRef.current = 0;
    setNewToday(0);
  }, []);
  const [bellOpen, setBellOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const bellRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setDark(document.documentElement.classList.contains("dark"));
  }, []);

  useEffect(() => {
    const load = async () => {
      try {
        const data = await apiFetch<{ sessions: SessionPublic[] }>("/api/status").catch(() => null);
        const sessions = (data as { sessions?: SessionPublic[] } | null)?.sessions ?? [];
        const next: AlertItem[] = [];
        // Setiap nomor mempunyai sesi sendiri dan hanya satu yang aktif:
        // bila ada sesi BAILEYS yang WORKING, sesi nomor lain yang belum
        // login / gagal adalah keadaan normal — jangan beri notifikasi.
        const hasWorkingBaileys = sessions.some((s) => s.engine === "BAILEYS" && s.status === "WORKING");
        for (const s of sessions) {
          if (hasWorkingBaileys && s.engine === "BAILEYS" && s.status !== "WORKING") continue;
          if (s.status === "SCAN_QR_CODE") next.push({ id: s.id + "-qr", title: `Sesi ${s.name} menunggu scan QR`, message: "Buka halaman Sessions untuk memindai QR.", tone: "amber" });
          if (s.status === "FAILED") next.push({ id: s.id + "-failed", title: `Sesi ${s.name} gagal terhubung`, message: "Periksa sesi lalu restart dari halaman Sessions.", tone: "rose" });
        }
        setAlerts(next);
        // Badge pesan baru: KPI messagesToday sesi aktif vs baseline harian.
        const count = (data as { kpi?: { messagesToday?: number } } | null)?.kpi?.messagesToday;
        if (typeof count === "number") {
          todayCountRef.current = count;
          const key = `wa-seen-msgs:${new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" })}`;
          try {
            const raw = localStorage.getItem(key);
            if (raw === null) {
              localStorage.setItem(key, String(count));
              newTodayRef.current = 0;
              setNewToday(0);
            } else {
              const nextNew = Math.max(0, count - (parseInt(raw, 10) || 0));
              // Toast melayang hanya saat jumlah baru bertambah dan
              // pengguna tidak sedang berada di Live Logs.
              if (nextNew > newTodayRef.current && !window.location.pathname.startsWith("/logs")) {
                toast.success(`${nextNew} pesan baru hari ini`, {
                  description: "Buka Live Logs untuk melihat pesan masuk terbaru.",
                  action: { label: "Lihat", onClick: () => router.push("/logs") },
                });
              }
              newTodayRef.current = nextNew;
              setNewToday(nextNew);
            }
          } catch { /* abaikan */ }
        }
      } catch {
        /* abaikan */
      }
    };
    load();
    const t = setInterval(load, 20000);
    return () => clearInterval(t);
  }, []);

  // Membuka Live Logs = pesan baru sudah dilihat.
  useEffect(() => {
    if (pathname?.startsWith("/logs")) markMessagesSeen();
  }, [pathname, markMessagesSeen]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (bellRef.current && !bellRef.current.contains(e.target as Node)) setBellOpen(false);
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) setProfileOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    try { localStorage.setItem("wa-theme", next ? "dark" : "light"); } catch { /* abaikan */ }
  };

  const [loggingOut, setLoggingOut] = useState(false);
  const logout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    // Endpoint kini menjawab segera; unlink + pembersihan kredensial
    // berjalan di server latar belakang.
    await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" }).catch(() => null);
    router.push("/login");
    router.refresh();
  };

  const segments = pathname.split("/").filter(Boolean);
  const crumb = segments[segments.length - 1] || "overview";

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-border bg-background/85 px-4 backdrop-blur lg:px-6">
      <button onClick={onMenu} className="rounded-md p-2 hover:bg-accent lg:hidden" aria-label="Buka menu">
        <Menu className="size-5" />
      </button>
      <button onClick={onToggleCollapse} className="hidden rounded-md p-2 hover:bg-accent lg:block" aria-label="Ciutkan sidebar">
        <PanelLeft className="size-5" />
      </button>

      <nav className="flex items-center gap-1.5 text-sm" aria-label="Breadcrumb">
        <span className="text-muted-foreground">WA-Pulse AI</span>
        <ChevronRight className="size-3.5 text-muted-foreground" />
        <span className="font-semibold">{LABELS[crumb] ?? crumb}</span>
      </nav>

      <div className="ml-auto flex items-center gap-1.5">
        <Button variant="ghost" size="icon" onClick={toggleTheme} aria-label="Ganti tema" title={dark ? "Mode terang" : "Mode gelap"}>
          {dark ? <Sun className="size-[18px]" /> : <Moon className="size-[18px]" />}
        </Button>

        <div className="relative" ref={bellRef}>
          <Button variant="ghost" size="icon" onClick={() => setBellOpen((v) => !v)} aria-label="Notifikasi" className="relative">
            <Bell className="size-[18px]" />
            {(newToday > 0 || alerts.length > 0) && (
              <span className="absolute right-1.5 top-1.5 flex size-4 items-center justify-center rounded-full bg-rose-500 font-mono text-[9px] font-bold text-white">
                {newToday > 0 ? (newToday > 99 ? "99+" : newToday) : alerts.length}
              </span>
            )}
          </Button>
          {bellOpen && (
            <div className="absolute right-0 top-11 z-50 w-80 rounded-xl border bg-popover p-2 shadow-lg">
              <p className="px-2 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Notifikasi realtime</p>
              {newToday > 0 && (
                <button
                  onClick={() => { markMessagesSeen(); setBellOpen(false); router.push("/logs"); }}
                  className="w-full rounded-lg px-2 py-2 text-left hover:bg-accent"
                >
                  <p className="text-sm font-medium text-emerald-500">{newToday} pesan baru hari ini</p>
                  <p className="text-xs text-muted-foreground">Buka Live Logs untuk melihat pesan masuk terbaru.</p>
                </button>
              )}
              {alerts.length === 0 && newToday === 0 ? (
                <p className="px-2 py-3 text-sm text-muted-foreground">Tidak ada peringatan. Semua sesi terpantau normal.</p>
              ) : (
                alerts.map((a) => (
                  <div key={a.id} className="rounded-lg px-2 py-2 hover:bg-accent">
                    <p className={cn("text-sm font-medium", a.tone === "rose" ? "text-rose-500" : "text-amber-500")}>{a.title}</p>
                    <p className="text-xs text-muted-foreground">{a.message}</p>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        <div className="relative" ref={profileRef}>
          <button onClick={() => setProfileOpen((v) => !v)} className="flex items-center gap-2 rounded-full p-1 hover:bg-accent" aria-label="Profil admin">
            <span className="flex size-8 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
              <User className="size-4" />
            </span>
            <span className="hidden text-left sm:block">
              <span className="block text-sm font-medium leading-tight">Admin</span>
              <span className="block text-[11px] leading-tight text-muted-foreground">Administrator</span>
            </span>
          </button>
          {profileOpen && (
            <div className="absolute right-0 top-11 z-50 w-52 rounded-xl border bg-popover p-2 shadow-lg">
              <button onClick={logout} disabled={loggingOut} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm hover:bg-accent disabled:opacity-60">
                {loggingOut ? <Loader2 className="size-4 animate-spin" /> : <LogOut className="size-4" />}
                {loggingOut ? "Keluar…" : "Keluar"}
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
