import { z } from "zod";

/**
 * Kontrak payload KPI sync dari CakraHR (KpiSyncService::push):
 * { source_system, periode, batch, data[] } per batch maks 100 karyawan.
 * Kunci idempotensi per baris: {nik}|{periode}.
 */
export const kpiSyncPayloadSchema = z.object({
  source_system: z.string().min(1).max(64),
  periode: z.string().regex(/^\d{4}-\d{2}$/, "periode harus YYYY-MM"),
  batch: z.string().min(1).max(64),
  data: z.array(
    z.object({
      nik: z.string().min(1).max(64),
      nama: z.string().max(255).default(""),
      perusahaan: z.string().max(255).default(""),
      idempotency_key: z.string().min(1).max(128),
      hari_kerja_hadir: z.coerce.number().int().min(0).default(0),
      hari_dinas_luar: z.coerce.number().int().min(0).default(0),
      total_menit_terlambat: z.coerce.number().int().min(0).default(0),
      rata_rata_kpi_harian: z.coerce.number().min(0).default(0),
      skor_kpi_final: z.coerce.number().min(0).default(0),
      status_approval: z.string().max(32).default("verified"),
    }),
  ).min(1).max(100),
});

export type KpiSyncPayload = z.infer<typeof kpiSyncPayloadSchema>;
