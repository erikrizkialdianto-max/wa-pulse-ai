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

/**
 * Hasilkan PDF tabulasi sebagai TABEL sungguhan (A4 potrait):
 * header kolom, garis pembatas sel, baris berganti latar, dan header
 * tabel yang berulang otomatis di setiap halaman baru.
 */
export async function exportTabulasiPdf(input: PdfExportInput): Promise<Blob> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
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

  // Kolom tabel: Pengirim | Jml | Waktu | Isi/Ringkasan
  const cols = [
    { title: "Pengirim", w: 48 },
    { title: "Jml", w: 12, align: "center" as const },
    { title: "Waktu", w: 30 },
    { title: "Isi / Ringkasan Singkat", w: contentW - 48 - 12 - 30 },
  ];
  const headerH = 8;
  const drawHeader = () => {
    doc.setFillColor(20, 83, 45);
    doc.setTextColor(255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    let x = margin;
    for (const c of cols) {
      doc.rect(x, y, c.w, headerH, "F");
      const tx = c.align === "center" ? x + c.w / 2 : x + 2;
      doc.text(c.title, tx, y + 5.4, c.align === "center" ? { align: "center" } : undefined);
      x += c.w;
    }
    doc.setTextColor(0);
    doc.setFont("helvetica", "normal");
    y += headerH;
  };
  drawHeader();

  const groups = groupTabulasi(input.rows);
  groups.forEach((g, idx) => {
    const senderLines = [
      ...doc.splitTextToSize(g.label, cols[0].w - 4),
      ...(g.senderNumber ? doc.splitTextToSize(g.senderNumber, cols[0].w - 4) : []),
    ];
    const timeLines = doc.splitTextToSize(`${fmtTime(g.firstAt)} \u2013 ${fmtTime(g.lastAt)}`, cols[2].w - 4);
    const bodyLines = doc.splitTextToSize(g.summary, cols[3].w - 4);
    const lineH = 4.2;
    const rowH = Math.max(senderLines.length, timeLines.length, bodyLines.length, 1) * lineH + 3;

    if (y + rowH > pageH - margin) {
      doc.addPage();
      y = margin;
      drawHeader();
    }

    if (idx % 2 === 1) {
      doc.setFillColor(243, 244, 246);
      doc.rect(margin, y, contentW, rowH, "F");
    }
    // Garis vertikal antar kolom + garis bawah baris
    doc.setDrawColor(209, 213, 219);
    doc.setLineWidth(0.2);
    let bx = margin;
    for (const c of cols) {
      doc.line(bx, y, bx, y + rowH);
      bx += c.w;
    }
    doc.line(margin + contentW, y, margin + contentW, y + rowH);
    doc.line(margin, y + rowH, margin + contentW, y + rowH);

    doc.setFontSize(9.5);
    let ty = y + 4.4;
    doc.setFont("helvetica", "bold");
    for (const line of senderLines) {
      doc.text(String(line), margin + 2, ty);
      ty += lineH;
    }
    doc.setFont("helvetica", "normal");
    doc.text(String(g.count), margin + cols[0].w + cols[1].w / 2, y + 4.4, { align: "center" });

    let wy = y + 4.4;
    for (const line of timeLines) {
      doc.text(String(line), margin + cols[0].w + cols[1].w + 2, wy);
      wy += lineH;
    }
    let by = y + 4.4;
    for (const line of bodyLines) {
      doc.text(String(line), margin + cols[0].w + cols[1].w + cols[2].w + 2, by);
      by += lineH;
    }

    y += rowH;
  });

  return doc.output("blob");
}
