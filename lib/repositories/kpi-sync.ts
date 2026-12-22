import { db } from "@/lib/db";
import type { KpiSyncPayload } from "@/lib/kpi-sync-schema";

/** Repository penerima KPI sync dari CakraHR (upsert per idempotency_key). */
export async function upsertKpiBatch(payload: KpiSyncPayload): Promise<{ written: number; added: number; updated: number }> {
  let added = 0;
  for (const row of payload.data) {
    const existing = await db.kpiSyncRecord.findUnique({
      where: { idempotencyKey: row.idempotency_key },
      select: { id: true },
    });
    await db.kpiSyncRecord.upsert({
      where: { idempotencyKey: row.idempotency_key },
      create: {
        sourceSystem: payload.source_system,
        periode: payload.periode,
        batch: payload.batch,
        nik: row.nik,
        nama: row.nama,
        perusahaan: row.perusahaan,
        idempotencyKey: row.idempotency_key,
        hariKerjaHadir: row.hari_kerja_hadir,
        hariDinasLuar: row.hari_dinas_luar,
        totalMenitTerlambat: row.total_menit_terlambat,
        rataRataKpiHarian: row.rata_rata_kpi_harian,
        skorKpiFinal: row.skor_kpi_final,
        statusApproval: row.status_approval,
      },
      update: {
        sourceSystem: payload.source_system,
        batch: payload.batch,
        nama: row.nama,
        perusahaan: row.perusahaan,
        hariKerjaHadir: row.hari_kerja_hadir,
        hariDinasLuar: row.hari_dinas_luar,
        totalMenitTerlambat: row.total_menit_terlambat,
        rataRataKpiHarian: row.rata_rata_kpi_harian,
        skorKpiFinal: row.skor_kpi_final,
        statusApproval: row.status_approval,
      },
    });
    if (!existing) added++;
  }
  return { written: payload.data.length, added, updated: payload.data.length - added };
}

export function listKpiRecords(periode?: string, take = 200) {
  return db.kpiSyncRecord.findMany({
    where: periode ? { periode } : undefined,
    orderBy: [{ periode: "desc" }, { nik: "asc" }],
    take,
  });
}
