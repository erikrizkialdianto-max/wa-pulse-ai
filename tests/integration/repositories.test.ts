import "dotenv/config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { upsertGroup } from "@/lib/repositories/groups";
import { listUnsummarized, markSummarized, storeMessage } from "@/lib/repositories/messages";
import { createReport, findReportWithGroup, markReportSent } from "@/lib/repositories/reports";
import { createSession, deleteSession } from "@/lib/repositories/sessions";

/**
 * Integration test repository ↔ PostgreSQL sungguhan.
 * Aktif bila DATABASE_URL/TEST_DATABASE_URL tersedia (lokal: .env,
 * CI: service Postgres). Seluruh data uji dibersihkan di afterAll (cascade).
 */
const hasDb = Boolean(process.env.TEST_DATABASE_URL || process.env.DATABASE_URL);

describe.skipIf(!hasDb)("integration: repositories + PostgreSQL", () => {
  const suffix = `${Date.now()}`;
  let sessionId = "";
  let groupId = "";

  beforeAll(async () => {
    const session = await createSession({
      name: `test-it-${suffix}`,
      engine: "BAILEYS",
      status: "STOPPED",
    });
    sessionId = session.id;

    const group = await upsertGroup(sessionId, `test-${suffix}@g.us`, {
      groupName: `Grup Uji ${suffix}`,
      isAutoSummarize: false,
      scheduleCron: "0 17 * * *",
    });
    groupId = group.id;
  });

  afterAll(async () => {
    if (sessionId) await deleteSession(sessionId).catch(() => null);
  });

  it("simpan pesan lalu terbaca sebagai belum dirangkum, lalu tertandai", async () => {
    await storeMessage({
      sessionId,
      groupConfigId: groupId,
      groupJid: `test-${suffix}@g.us`,
      externalId: `ext-${suffix}-1`,
      senderNumber: "628000",
      senderName: "Penguji",
      messageType: "TEXT",
      content: "Dijual motor uji 2020 10jt nego",
      timestamp: new Date(),
    });

    const pending = await listUnsummarized(sessionId, `test-${suffix}@g.us`);
    expect(pending).toHaveLength(1);
    expect(pending[0].content).toContain("Dijual motor uji");

    await markSummarized(pending.map((m) => m.id));
    expect(await listUnsummarized(sessionId, `test-${suffix}@g.us`)).toHaveLength(0);
  });

  it("buat laporan lalu catat destination + sentAt saat terkirim", async () => {
    const report = await createReport({
      group: { connect: { id: groupId } },
      periodStart: new Date(),
      periodEnd: new Date(),
      structuredData: [],
      markdownSummary: "uji",
      sentToWa: false,
      destination: "628111",
    });

    const sentAt = new Date();
    await markReportSent(report.id, "628111", sentAt);

    const found = await findReportWithGroup(report.id);
    expect(found?.sentToWa).toBe(true);
    expect(found?.destination).toBe("628111");
    expect(found?.sentAt?.toISOString()).toBe(sentAt.toISOString());
  });
});
