"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Gauge, LayoutDashboard, MonitorSmartphone, Sparkles, ScrollText, Webhook, Settings, X } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/overview", label: "Overview", icon: LayoutDashboard },
  { href: "/sessions", label: "Sessions", icon: MonitorSmartphone },
  { href: "/summarizer", label: "AI Summarizer", icon: Sparkles },
  { href: "/logs", label: "Live Logs", icon: ScrollText },
  { href: "/kpi", label: "KPI CakraHR", icon: Gauge },
  { href: "/webhooks", label: "Webhooks & API", icon: Webhook },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function Sidebar({
  collapsed,
  mobileOpen,
  onCloseMobile,
}: {
  collapsed: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}) {
  const pathname = usePathname();
  const [ram, setRam] = useState<string>("—");

  useEffect(() => {
    const read = () => {
      const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
      if (mem) setRam(`${Math.round(mem.usedJSHeapSize / 1048576)}MB`);
    };
    read();
    const t = setInterval(read, 5000);
    return () => clearInterval(t);
  }, []);

  return (
    <>
      {mobileOpen && (
        <button
          aria-label="Tutup menu"
          onClick={onCloseMobile}
          className="fixed inset-0 z-40 bg-black/60 lg:hidden"
        />
      )}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex flex-col border-r border-border bg-card transition-all duration-200 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0",
          collapsed ? "w-[76px]" : "w-64",
          mobileOpen ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex h-16 items-center gap-3 border-b border-border px-4">
          <span className="flex size-9 shrink-0 -skew-x-6 items-center justify-center rounded-lg bg-emerald-500 font-mono text-sm font-black text-emerald-950">
            <span className="skew-x-6">WA</span>
          </span>
          {!collapsed && (
            <div className="min-w-0">
              <p className="truncate font-display text-[15px] font-extrabold uppercase tracking-wide">WA-Pulse AI</p>
              <p className="truncate text-[11px] text-muted-foreground">WhatsApp Gateway</p>
            </div>
          )}
          <button onClick={onCloseMobile} className="ml-auto rounded-md p-1.5 hover:bg-accent lg:hidden" aria-label="Tutup menu">
            <X className="size-4" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto p-3">
          {NAV.map((item) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onCloseMobile}
                title={collapsed ? item.label : undefined}
                className={cn(
                  "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
                  active
                    ? "bg-emerald-500 text-emerald-950 shadow-sm"
                    : "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
                  collapsed && "justify-center px-0",
                )}
              >
                <Icon className="size-[18px] shrink-0" />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-border p-4">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="relative flex size-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
              <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
            </span>
            {!collapsed && (
              <span className="font-mono tabular-nums">
                Engine: Baileys v7 • RAM: {ram}
              </span>
            )}
          </div>
          {!collapsed && <p className="mt-1.5 text-[11px] text-muted-foreground">Fonnte siap — server sehat</p>}
        </div>
      </aside>
    </>
  );
}
