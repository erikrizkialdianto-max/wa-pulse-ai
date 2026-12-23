import { sha256Hex } from "@/lib/ai-meta";
import { db } from "@/lib/db";

/** Pencatatan audit tanya-jawab (/aiapp hybrid), padanan audit_event onprem-ai. */
export function recordAiAudit(params: {
  channel: string;
  actor?: string;
  question: string;
  outcome: "answered" | "not_found" | "blocked" | "gagal";
  reason?: string | null;
  sourceIds?: string[];
  topScore?: number | null;
  mode?: string;
  latencyMs?: number | null;
}) {
  return db.aiAuditEvent
    .create({
      data: {
        channel: params.channel,
        actor: params.actor ?? "dashboard",
        question: params.question.slice(0, 500),
        questionHash: sha256Hex(params.question),
        outcome: params.outcome,
        reason: params.reason ?? null,
        sourceIds: params.sourceIds ?? [],
        topScore: params.topScore ?? null,
        mode: params.mode ?? "extractive",
        latencyMs: params.latencyMs ?? null,
      },
    })
    .catch(() => null);
}
