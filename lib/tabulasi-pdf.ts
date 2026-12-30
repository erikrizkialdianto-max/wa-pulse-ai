import type { TabulasiRow } from "@/types/whatsapp";

/** Baris tabulasi per judul grup: judul grup + pesan pertama pengirim. */
export interface TabulasiPdfGroup {
  label: string;
  senderNumber: string;
  count: number;
  firstAt: string;
  lastAt: string;
  summary: string;
}

const fmtTime = (iso: string): string =>
  new Date(iso).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });

/** Kelompokkan pesan sumber per pengirim untuk tabel/PDF (urutan pertama muncul). */
export function groupTabulasi(rows: TabulasiRow[]): TabulasiPdfGroup[] {
  const map = new Map<string, TabulasiPdfGroup & { texts: string[] }>();
  for (const r of rows) {
    const label = r.senderName?.trim() || r.senderNumber || "Anggota grup";
    const key = label.toLowerCase();
    const cur = map.get(key) ?? {
      label,
      senderNumber: r.senderNumber ?? "",
      count: 0,
      firstAt: r.timestamp,
      lastAt: r.timestamp,
      summary: "",
      texts: [],
    };
    cur.count += 1;
    if (r.senderNumber && !cur.senderNumber) cur.senderNumber = r.senderNumber;
    if (!cur.summary && r.aiVisionNote?.trim()) cur.summary = r.aiVisionNote.trim().slice(0, 220);
    if (r.content?.trim() && cur.texts.length < 3) cur.texts.push(r.content.trim());
    map.set(key, cur);
  }
  return [...map.values()].map(({ texts, ...g }) => ({
    ...g,
    summary: g.summary || texts.join(" \u00b7 ").slice(0, 240) || "\u2014",
  }));
}

interface PdfExportInput {
  groupName: string;
  periodStart: string;
  periodEnd: string;
  messageCount: number;
  rows: TabulasiRow[];
}

/** Hasilkan PDF tabulasi per pengirim (A4 potrait, teks mengalir per baris). */
export async function exportTabulasiPdf(input: PdfExportInput): Promise<Blob> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const margin = 14;
  const contentW = pageW - margin * 2;
  let y = 16;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text(`Tabulasi \u2014 ${input.groupName}`, margin, y);
  y += 6;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  const fmtDate = (iso: string) =>
    new Date(iso).toLocaleString("id-ID", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  doc.text(
    `Periode: ${fmtDate(input.periodStart)} \u2013 ${fmtDate(input.periodEnd)}  |  ${input.messageCount} pesan dirangkum`,
    margin,
    y,
  );
  y += 4;
  doc.setDrawColor(20, 83, 45);
  doc.setLineWidth(0.6);
  doc.line(margin, y, pageW - margin, y);
  y += 8;

  const groups = groupTabulasi(input.rows);
  for (const g of groups) {
    const lines = doc.splitTextToSize(g.summary, contentW);
    const needed = 5 + lines.length * 4.4 + 4;
    if (y + needed > 282) {
      doc.addPage();
      y = 16;
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.text(g.label, margin, y);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(110);
    const meta = `${g.count} pesan \u00b7 ${fmtTime(g.firstAt)} \u2013 ${fmtTime(g.lastAt)}${g.senderNumber ? " \u00b7 " + g.senderNumber : ""}`;
    doc.text(meta, margin, y + 4.4);
    doc.setTextColor(0);
    y += 9;
    doc.setFontSize(10);
    for (const line of lines) {
      doc.text(line, margin, y);
      y += 4.4;
    }
    y += 4;
  }

  return doc.output("blob");
}
