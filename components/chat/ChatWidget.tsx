"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, MessageCircle, Send, X } from "lucide-react";
import { toast } from "sonner";
import { apiFetch, type GroupConfig } from "@/types/whatsapp";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

const GREETING: ChatMessage = {
  role: "assistant",
  content: "Halo, saya asisten WA-Pulse. Tanya apa saja tentang isi grup, rangkuman, atau data KPI yang tersimpan — saya jawab dari data aplikasi.",
};

/**
 * Widget chatbot dashboard: tanya-jawab AI atas konteks rangkuman + pesan
 * grup tersimpan. Tidak mengirim apa pun ke WhatsApp.
 */
export function ChatWidget() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([GREETING]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [groupId, setGroupId] = useState<string>("");
  const [groups, setGroups] = useState<GroupConfig[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open && groups.length === 0) {
      apiFetch<{ groups: GroupConfig[] }>("/api/groups")
        .then((d) => setGroups(d.groups))
        .catch(() => null);
    }
  }, [open, groups.length]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, open]);

  const send = async () => {
    const text = input.trim();
    if (!text || sending) return;
    const next: ChatMessage[] = [...messages, { role: "user", content: text }];
    setMessages(next);
    setInput("");
    setSending(true);
    try {
      const ask = () =>
        apiFetch<{ answer: string }>("/api/chatbot", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            messages: next.filter((m) => m !== GREETING).slice(-20),
            ...(groupId ? { groupId } : {}),
          }),
        });
      let data: { answer: string };
      try {
        data = await ask();
      } catch {
        // Provider AI gratis kadang timeout/429 sesaat — coba sekali lagi.
        await new Promise((r) => setTimeout(r, 2000));
        data = await ask();
      }
      setMessages([...next, { role: "assistant", content: data.answer }]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Chatbot gagal menjawab");
      setMessages([...next, { role: "assistant", content: "Maaf, saya gagal menjawab saat ini. Coba lagi sebentar lagi." }]);
    } finally {
      setSending(false);
    }
  };

  if (!open) {
    return (
      <Button
        onClick={() => setOpen(true)}
        className="fixed right-4 bottom-4 z-50 h-12 rounded-full px-4 shadow-xl"
        aria-label="Buka chat AI"
      >
        <MessageCircle /> Chat AI
      </Button>
    );
  }

  return (
    <div className="fixed right-4 bottom-4 z-50 flex h-[540px] w-[380px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border bg-card shadow-2xl">
      <div className="flex items-center gap-2 border-b bg-accent/40 px-4 py-3">
        <MessageCircle className="size-4 text-primary" />
        <p className="text-sm font-semibold">Asisten AI WA-Pulse</p>
        <select
          value={groupId}
          onChange={(e) => setGroupId(e.target.value)}
          className="ml-auto h-7 max-w-[150px] rounded-md border border-input bg-background px-2 text-xs shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="Konteks grup chatbot"
        >
          <option value="">Semua grup</option>
          {groups.map((g) => (
            <option key={g.id} value={g.id}>{g.groupName}</option>
          ))}
        </select>
        <Button variant="ghost" size="icon" className="size-7" onClick={() => setOpen(false)} aria-label="Tutup chat AI">
          <X className="size-4" />
        </Button>
      </div>

      <div ref={scrollRef} className="flex-1 space-y-2 overflow-y-auto px-3 py-3">
        {messages.map((m, i) => (
          <div
            key={i}
            className={cn(
              "max-w-[85%] rounded-xl px-3 py-2 text-sm leading-relaxed whitespace-pre-wrap",
              m.role === "user"
                ? "ml-auto bg-primary text-primary-foreground"
                : "bg-muted text-foreground",
            )}
          >
            {m.role === "assistant"
              ? m.content.replace(/\*\*([\s\S]+?)\*\*/g, "$1").replace(/^#{1,6}\s+/gm, "")
              : m.content}
          </div>
        ))}
        {sending && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="animate-spin" /> AI sedang membaca data…
          </div>
        )}
      </div>

      <form
        className="flex gap-2 border-t p-3"
        onSubmit={(e) => { e.preventDefault(); void send(); }}
      >
        <Input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Tanya tentang isi grup / rangkuman…"
          aria-label="Pesan untuk asisten AI"
          disabled={sending}
        />
        <Button type="submit" disabled={sending || !input.trim()} aria-label="Kirim pesan">
          {sending ? <Loader2 className="animate-spin" /> : <Send />}
        </Button>
      </form>
    </div>
  );
}
