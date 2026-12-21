// The sms.ir per-recipient (نظیر به نظیر) file of voting links (ELEC-06).
// Built in the browser from the rows the export action returns, like the
// other Excel downloads (utils/excelReport.ts). The file holds every listed
// owner's personal link, hence «محرمانه» in its name.

import type { SmsRow } from "@/server/elections/links";
import { plaqueList } from "@/lib/election/plaques";
import { formatTehranDate } from "./localeDate";
import { downloadWorkbook, FONT, loadWorkbookCtor } from "./excelReport";

/** `لینک-انتخابات-محرمانه-۱۴۰۵-۱۰-۱۹`, the date on the Tehran calendar. */
export function smsLinksFileName(now: Date = new Date()): string {
  return `لینک-انتخابات-محرمانه-${formatTehranDate(now).replace(/\//g, "-")}`;
}

/** First row the column names, then one row per recipient: mobile and
 *  message first, as the panel reads them, then name and plaques for the
 *  admin's own check. Mobiles are text, so the leading 0 survives. */
export async function downloadSmsLinksExcel(rows: SmsRow[], now: Date = new Date()) {
  const Workbook = await loadWorkbookCtor();
  const workbook = new Workbook();
  const sheet = workbook.addWorksheet("Sheet1");
  sheet.columns = [
    { header: "mobile", key: "mobile", width: 16, style: { numFmt: "@" } },
    { header: "message", key: "message", width: 80 },
    { header: "نام", key: "name", width: 24 },
    { header: "پلاک‌ها", key: "plaques", width: 18 },
  ];
  for (const row of rows) {
    sheet.addRow({
      mobile: row.mobile,
      message: row.message,
      name: row.name,
      plaques: plaqueList(row.plaques),
    });
  }
  sheet.getRow(1).font = { name: FONT, bold: true };
  sheet.getColumn("message").alignment = { wrapText: true, vertical: "top" };
  await downloadWorkbook(workbook, smsLinksFileName(now));
}
