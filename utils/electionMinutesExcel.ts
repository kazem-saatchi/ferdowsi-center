// Lays out the صورتجلسه (lib/election/minutes.ts) as a printable A4 Excel
// sheet, on the same setup as the other reports, ending in the signature
// table. ExcelJS loads only when asked for (utils/excelReport.ts).
import type { Row, Workbook, Worksheet } from "exceljs";
import type { Minutes } from "@/lib/election/minutes";
import {
  addBanner,
  borderRow,
  createReportSheet,
  downloadWorkbook,
  fillRow,
  FONT,
  GREY,
} from "./excelReport";

/** Six columns: as many as the widest table in the minutes has. */
const WIDTHS = [20, 30, 24, 18, 20, 18];
const LAST = WIDTHS.length;
/** Where each cell of a narrower table starts and ends. */
const PAIR: [number, number][] = [[1, 2], [3, LAST]];
const THIRDS: [number, number][] = [[1, 2], [3, 4], [5, LAST]];
const SINGLE: [number, number][] = WIDTHS.map((_, i) => [i + 1, i + 1]);

const LINE_HEIGHT = 16;
const SIGNATURE_HEIGHT = 42;

/** Fits WIDTHS on A4 portrait. A fixed scale, because Excel ignores manual
 *  page breaks on a "fit to width" sheet. */
const SCALE = 77;
/** Row points put on one page. A4 holds about 1028 at SCALE; staying under it
 *  means the breaks below decide where pages end, never the printer. */
const PAGE_HEIGHT = 970;

/** Adds one table row, each cell merged over its span. Excel does not grow a
 *  row for wrapped text in merged cells, so the height is worked out here. */
function addTableRow(sheet: Worksheet, cells: string[], spans: [number, number][]): Row {
  const row = sheet.addRow([]);
  let lines = 1;
  spans.forEach(([from, to], i) => {
    const text = cells[i] ?? "";
    if (to > from) sheet.mergeCells(row.number, from, row.number, to);
    row.getCell(from).value = text;
    const width = WIDTHS.slice(from - 1, to).reduce((sum, w) => sum + w, 0);
    lines = Math.max(lines, Math.ceil(text.length / width));
  });
  row.height = lines * LINE_HEIGHT + 4;
  row.font = { name: FONT, size: 10 };
  row.alignment = { horizontal: "right", vertical: "middle", wrapText: true, readingOrder: "rtl" };
  borderRow(row, LAST);
  return row;
}

function addHead(sheet: Worksheet, cells: string[], spans: [number, number][]) {
  const row = addTableRow(sheet, cells, spans);
  row.font = { name: FONT, size: 10, bold: true };
  fillRow(row, LAST, GREY.soft);
}

const addHeading = (sheet: Worksheet, text: string) =>
  addBanner(sheet, LAST, text, { height: 22, size: 11, fillColor: GREY.band });

/** Sets every page break. Rows in `keepWithNext` are never last on a page, so
 *  headings stay with their table and the signatures stay together. */
function paginate(sheet: Worksheet, keepWithNext: Set<number>) {
  let used = 0;
  for (let first = 1; first <= sheet.rowCount; ) {
    let last = first;
    while (keepWithNext.has(last) && last < sheet.rowCount) last++;
    let height = 0;
    for (let n = first; n <= last; n++) height += sheet.getRow(n).height;
    if (used > 0 && used + height > PAGE_HEIGHT) {
      sheet.getRow(first - 1).addPageBreak();
      used = 0;
    }
    used += height;
    first = last + 1;
  }
}

export async function buildMinutesWorkbook(minutes: Minutes): Promise<Workbook> {
  const { workbook, sheet } = await createReportSheet("صورتجلسه");
  sheet.columns = WIDTHS.map((width) => ({ width }));
  sheet.pageSetup.fitToPage = false;
  sheet.pageSetup.scale = SCALE;
  sheet.headerFooter.oddFooter = `&L${minutes.printedAt}&R&P / &N`;

  addBanner(sheet, LAST, minutes.title, { height: 30, size: 16, fillColor: GREY.title });
  addBanner(sheet, LAST, minutes.subtitle, { height: 22, size: 12, wrap: true });

  const keepWithNext = new Set<number>();
  const keepLast = () => keepWithNext.add(sheet.rowCount);

  for (const table of minutes.tables) {
    if (table.heading) {
      sheet.addRow([]).height = 8;
      keepLast();
      addHeading(sheet, table.heading);
      keepLast();
    }
    if (table.head) {
      addHead(sheet, table.head, SINGLE);
      keepLast();
    }
    for (const cells of table.rows) {
      const row = addTableRow(sheet, cells, table.head ? SINGLE : PAIR);
      // "label | value": the label side shaded.
      if (!table.head) fillRow(row, PAIR[0][1], GREY.faint);
    }
  }

  sheet.addRow([]).height = 8;
  const signaturesStart = sheet.rowCount;
  addHeading(sheet, "امضا");
  addHead(sheet, ["نام", "سمت", "امضا"], THIRDS);
  for (const { name, role } of minutes.signatures) {
    addTableRow(sheet, [name, role, ""], THIRDS).height = SIGNATURE_HEIGHT;
  }
  for (let n = signaturesStart; n < sheet.rowCount; n++) keepWithNext.add(n);

  paginate(sheet, keepWithNext);
  return workbook;
}

export async function downloadMinutesExcel(minutes: Minutes, fileName: string): Promise<void> {
  await downloadWorkbook(await buildMinutesWorkbook(minutes), fileName);
}
