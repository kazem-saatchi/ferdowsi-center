// Lays out the صورتجلسه (lib/election/minutes.ts) on A4 with jsPDF, the same
// setup as utils/tableExport.ts: the Vazir font from font/, right-aligned
// cells. Columns are reversed so the first one reads on the right.
//
// Imported lazily by the Results tab: jsPDF and the font are large.

import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { vazirFont64, vazirFontName } from "@/font/vazir-font";
import type { Minutes } from "@/lib/election/minutes";
import { pdfText } from "@/lib/election/pdfText";

const MARGIN = 14;
const GREY: [number, number, number] = [235, 235, 235];

const rtl = (row: string[]) => [...row].reverse().map(pdfText);

export function downloadMinutesPdf(minutes: Minutes, fileName: string): void {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  doc.addFileToVFS(`${vazirFontName}.ttf`, vazirFont64);
  doc.addFont(`${vazirFontName}.ttf`, vazirFontName, "normal");
  doc.setFont(vazirFontName);

  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  const right = width - MARGIN;
  let y = 18;

  doc.setFontSize(16);
  doc.text(pdfText(minutes.title), width / 2, y, { align: "center" });
  y += 8;
  doc.setFontSize(12);
  doc.text(pdfText(minutes.subtitle), width / 2, y, { align: "center" });
  y += 6;

  const styles = { font: vazirFontName, fontStyle: "normal" as const, halign: "right" as const, fontSize: 9 };
  const lastY = () => (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;

  for (const table of minutes.tables) {
    if (table.heading) {
      if (y > height - 40) {
        doc.addPage();
        y = 18;
      }
      doc.setFontSize(12);
      doc.text(pdfText(table.heading), right, y + 5, { align: "right" });
      y += 7;
    }
    autoTable(doc, {
      startY: y,
      head: table.head ? [rtl(table.head)] : undefined,
      body: table.rows.map(rtl),
      theme: "grid",
      margin: { left: MARGIN, right: MARGIN },
      styles,
      headStyles: { ...styles, fillColor: GREY, textColor: 20 },
      // A label | value table: the label column (on the right) shaded.
      columnStyles: table.head ? {} : { 1: { fillColor: [248, 248, 248], cellWidth: 70 } },
    });
    y = lastY() + 4;
  }

  if (y > height - 60) {
    doc.addPage();
    y = 18;
  }
  doc.setFontSize(12);
  doc.text("امضا", right, y + 5, { align: "right" });
  y += 7;
  autoTable(doc, {
    startY: y,
    head: [rtl(["نام", "سمت", "امضا"])],
    body: minutes.signatures.map((s) => rtl([s.name, s.role, ""])),
    theme: "grid",
    margin: { left: MARGIN, right: MARGIN },
    styles: { ...styles, minCellHeight: 14, valign: "middle" },
    headStyles: { ...styles, fillColor: GREY, textColor: 20 },
  });

  const pages = doc.getNumberOfPages();
  doc.setFontSize(8);
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    doc.text(minutes.printedAt, MARGIN, height - 8, { align: "left" });
  }
  doc.save(`${fileName}.pdf`);
}
