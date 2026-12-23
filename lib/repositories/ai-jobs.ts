import { db } from "@/lib/db";

/** Repository AiJob: antrean/provenans proses AI yang idempoten. */

export interface AiJobProvenance {
  model?: string | null;
  provider?: string | null;
  promptHash?: string | null;
  sourceHash?: string | null;
}

export function findAiJobByKey(idempotencyKey: string) {
  return db.aiJob.findUnique({ where: { idempotencyKey } });
}

/** Buat job baru, atau pakai ulang job gagal/berakhir dengan kunci yang sama. */
export async function claimAiJob(params: {
  kind: string;
  groupId?: string | null;
  idempotencyKey: string;
  maxAttempts?: number;
  provenance: AiJobProvenance;
}) {
  const existing = await findAiJobByKey(params.idempotencyKey);
  if (existing) {
    return db.aiJob.update({
      where: { id: existing.id },
      data: {
        status: "running",
        attempt: { increment: 1 },
        startedAt: new Date(),
        finishedAt: null,
        errorCode: null,
        groupId: params.groupId ?? existing.groupId,
        model: params.provenance.model ?? existing.model,
        provider: params.provenance.provider ?? existing.provider,
        promptHash: params.provenance.promptHash ?? existing.promptHash,
        sourceHash: params.provenance.sourceHash ?? existing.sourceHash,
      },
    });
  }
  return db.aiJob.create({
    data: {
      kind: params.kind,
      groupId: params.groupId ?? null,
      idempotencyKey: params.idempotencyKey,
      status: "running",
      attempt: 1,
      maxAttempts: params.maxAttempts ?? 3,
      startedAt: new Date(),
      model: params.provenance.model ?? null,
      provider: params.provenance.provider ?? null,
      promptHash: params.provenance.promptHash ?? null,
      sourceHash: params.provenance.sourceHash ?? null,
    },
  });
}

export function finishAiJob(id: string, reportId?: string | null) {
  return db.aiJob.update({
    where: { id },
    data: { status: "sukses", finishedAt: new Date(), errorCode: null, reportId: reportId ?? undefined },
  });
}

export function failAiJob(id: string, errorCode: string) {
  return db.aiJob.update({
    where: { id },
    data: {
      status: "gagal",
      finishedAt: new Date(),
      errorCode,
      nextRetryAt: new Date(Date.now() + 60_000),
    },
  }).catch(() => null);
}
