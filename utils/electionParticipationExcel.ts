// The participation Excel (ELEC-11) on the same A4 sheet as the other
// reports: one row per voter, never their choices. The rows come from
// lib/election/participation.ts.
import type { ParticipationRow } from "@/lib/election/participation";
import { PARTICIPATION_COLUMNS } from "@/lib/election/participation";
import {
  addBanner,
  borderRow,
  createReportSheet,
  downloadWorkbook,
  fillRow,
  FONT,
  GREY,
} from "./excelReport";

export async function downloadParticipationExcel(
  title: string,
  subtitle: string,
  rows: ParticipationRow[],
  fileName: string
): Promise<void> {
  const { workbook, sheet } = await createReportSheet("مشارکت", "landscape");
  const last = PARTICIPATION_COLUMNS.length;
  sheet.columns = PARTICIPATION_COLUMNS.map((c) => ({ width: c.width }));

  addBanner(sheet, last, title, { height: 26, size: 14, fillColor: GREY.title });
  addBanner(sheet, last, subtitle, { height: 20, size: 10, bold: false, wrap: true });

  const head = sheet.addRow(PARTICIPATION_COLUMNS.map((c) => c.header));
  head.font = { name: FONT, size: 10, bold: true };
  head.alignment = { horizontal: "center", vertical: "middle", readingOrder: "rtl" };
  fillRow(head, last, GREY.band);
  borderRow(head, last);

  for (const row of rows) {
    const line = sheet.addRow(PARTICIPATION_COLUMNS.map((c) => row[c.key]));
    line.font = { name: FONT, size: 10 };
    line.alignment = { vertical: "middle", readingOrder: "rtl", wrapText: true };
    if (row.annulled) fillRow(line, last, GREY.soft);
    borderRow(line, last);
  }
  sheet.views = [{ rightToLeft: true, showGridLines: false, state: "frozen", ySplit: 3 }];

  await downloadWorkbook(workbook, fileName);
}
