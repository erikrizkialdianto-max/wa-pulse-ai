import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { normalizeRecipient } from "@/lib/phone";

const patchSchema = z.object({
  groupName: z.string().min(1).max(160).optional(),
  isMonitored: z.boolean().optional(),
  isAutoSummarize: z.boolean().optional(),
  scheduleCron: z.string().max(64).optional(),
  targetRecipient: z.string().max(64).nullable().optional(),
  customPrompt: z.string().max(4000).nullable().optional(),
});

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireApiAuth(req);
  if (denied) return denied;
  const { id } = await params;
  const parsed = patchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, error: parsed.error.issues[0]?.message }, { status: 400 });

  const data = { ...parsed.data };
  if (data.targetRecipient !== undefined) data.targetRecipient = normalizeRecipient(data.targetRecipient);

  const group = await db.groupConfig.update({ where: { id }, data });
  return NextResponse.json({ ok: true, group });
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireApiAuth(req);
  if (denied) return denied;
  const { id } = await params;
  await db.groupConfig.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
